#Requires -Version 7.4
param([string]$Existing,[switch]$Rotate)
$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA 'HarborCommerce/Team'
$dp=[System.Security.Cryptography.ProtectedData]
$scope=[System.Security.Cryptography.DataProtectionScope]::CurrentUser
# Rebuild from the existing encrypted package on the original build account.
if ((Test-Path -LiteralPath $Existing) -and !$Rotate) {
    $assembly=[Reflection.Assembly]::Load([IO.File]::ReadAllBytes($Existing))
    $stream=$assembly.GetManifestResourceStream('team.bin')
    if (!$stream) { throw 'Existing output is not a team package.' }
    $reader=[IO.StreamReader]::new($stream)
    try { $json=$reader.ReadToEnd() } finally { $reader.Dispose() }
    $id=($json | ConvertFrom-Json).id
    if ($id -cnotmatch '^[0-9A-F]{64}$') {throw 'Invalid team identifier.'}
    $key=$dp::Unprotect([IO.File]::ReadAllBytes((Join-Path $dir "$id.owner")), $null, $scope)
    if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($key)) -cne $id) { throw 'Team account mismatch.' }
    return $json
}
$googlePath=(Get-Content -LiteralPath 'build/private/credential-path.txt' -Raw).Trim()
$google=Get-Content -LiteralPath $googlePath -Raw | ConvertFrom-Json
if ($google.type -ne 'service_account' -or !$google.private_key) {throw 'Invalid Google account.'}
$domain=(Read-Host 'Shopify domain' -MaskInput).Trim().ToLowerInvariant()
$client=(Read-Host 'Client ID' -MaskInput).Trim()
$secret=(Read-Host 'Client secret' -MaskInput).Trim()
if ($domain -notmatch '^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$' -or !$client -or !$secret) {throw 'Invalid Shopify input.'}
$payload=@{google=$google; shop=@{domain=$domain;client=$client;secret=$secret}} | ConvertTo-Json -Depth 6 -Compress
$plain=[Text.Encoding]::UTF8.GetBytes($payload)
$key=[Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
$id=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($key))
$nonce=[Security.Cryptography.RandomNumberGenerator]::GetBytes(12)
$cipher=[byte[]]::new($plain.Length)
$tag=[byte[]]::new(16)
$aes=[Security.Cryptography.AesGcm]::new($key,16)
try {
    $aes.Encrypt($nonce,$plain,$cipher,$tag)
    [IO.Directory]::CreateDirectory($dir) | Out-Null
    [IO.File]::WriteAllBytes((Join-Path $dir "$id.owner"),$dp::Protect($key,$null,$scope))
    @{id=$id;iv=[Convert]::ToBase64String($nonce);box=[Convert]::ToBase64String([byte[]]($cipher+$tag))} | ConvertTo-Json -Compress
} finally { $aes.Dispose(); [Array]::Clear($plain); [Array]::Clear($key) }
