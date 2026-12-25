#Requires -Version 7.4
param([string]$Existing,[switch]$Rotate,[Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference='Stop'
if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($Destination)) -ne (Resolve-Path "$PSScriptRoot/../build/private").Path -or
    [IO.Path]::GetFileName($Destination) -notmatch '^[a-f0-9]{32}\.bin$' -or (Test-Path -LiteralPath $Destination)) {
    throw 'Expected a new private build resource.'
}
# The team executable is a credential. Never print its payload or place it in the public build.
if ((Test-Path -LiteralPath $Existing) -and !$Rotate) {
    $assembly=[Reflection.Assembly]::Load([IO.File]::ReadAllBytes($Existing))
    $stream=$assembly.GetManifestResourceStream('team.bin')
    if (!$stream) { throw 'Existing output is not a team package.' }
    $reader=[IO.StreamReader]::new($stream)
    try { $json=$reader.ReadToEnd() } finally { $reader.Dispose() }
    $package=$json | ConvertFrom-Json
    $id=$package.id
    if ($id -cnotmatch '^[0-9A-F]{64}$') {throw 'Invalid team identifier.'}
    if ($package.unlock) {
        [IO.File]::WriteAllText($Destination,$json)
        return
    }
    # One-time migration by the original build owner. Preserve the data profile,
    # use a fresh package key, and keep the previous activation secret off the distribution.
    $owner=Join-Path $env:LOCALAPPDATA "HarborCommerce/Team/$id.owner"
    $key=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($owner),$null,'CurrentUser')
    $aes=[Security.Cryptography.AesGcm]::new($key,16)
    try {
        if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($key)) -cne $id) { throw 'Team account mismatch.' }
        $box=[Convert]::FromBase64String($package.box)
        $plain=[byte[]]::new($box.Length-16)
        $aes.Decrypt([Convert]::FromBase64String($package.iv),[byte[]]$box[0..($plain.Length-1)],[byte[]]$box[-16..-1],$plain)
    } finally { $aes.Dispose(); [Array]::Clear($key) }
} else {
    $googlePath=(Get-Content -LiteralPath 'build/private/credential-path.txt' -Raw).Trim()
    $google=Get-Content -LiteralPath $googlePath -Raw | ConvertFrom-Json
    if ($google.type -ne 'service_account' -or !$google.private_key) {throw 'Invalid Google account.'}
    $domain=(Read-Host 'Shopify domain' -MaskInput).Trim().ToLowerInvariant()
    $client=(Read-Host 'Client ID' -MaskInput).Trim()
    $secret=(Read-Host 'Client secret' -MaskInput).Trim()
    if ($domain -notmatch '^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$' -or !$client -or !$secret) {throw 'Invalid Shopify input.'}
    $payload=@{google=$google; shop=@{domain=$domain;client=$client;secret=$secret}} | ConvertTo-Json -Depth 6 -Compress
    $plain=[Text.Encoding]::UTF8.GetBytes($payload)
    $id=[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
}
$key=[Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
$nonce=[Security.Cryptography.RandomNumberGenerator]::GetBytes(12)
$cipher=[byte[]]::new($plain.Length)
$tag=[byte[]]::new(16)
$aes=[Security.Cryptography.AesGcm]::new($key,16)
try {
    $aes.Encrypt($nonce,$plain,$cipher,$tag)
    $resource=@{id=$id;iv=[Convert]::ToBase64String($nonce);box=[Convert]::ToBase64String([byte[]]($cipher+$tag));unlock=[Convert]::ToBase64String($key)} | ConvertTo-Json -Compress
    [IO.File]::WriteAllText($Destination,$resource)
} finally { $aes.Dispose(); [Array]::Clear($plain); [Array]::Clear($key) }
