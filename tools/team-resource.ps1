#Requires -Version 7.4
param([string]$Existing,[switch]$Rotate,[switch]$ChangePassword,[Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference='Stop'
if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($Destination)) -ne (Resolve-Path "$PSScriptRoot/../build/private").Path -or
    [IO.Path]::GetFileName($Destination) -notmatch '^[a-f0-9]{32}\.bin$' -or (Test-Path -LiteralPath $Destination)) {
    throw 'Expected a new private build resource.'
}
function Read-TeamKey([byte[]]$Salt, [string]$Prompt, [switch]$ConfirmPassword) {
    $password = Read-Host $Prompt -MaskInput
    if (!$password -or ($ConfirmPassword -and ($password.Length -lt 8 -or
        $password -cne (Read-Host 'Confirm team password' -MaskInput)))) { throw 'Password must match and contain at least 8 characters.' }
    return ,([Security.Cryptography.Rfc2898DeriveBytes]::Pbkdf2($password,$Salt,600000,'SHA256',32))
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
    if ($package.salt -and !$package.unlock -and !$ChangePassword) {
        [IO.File]::WriteAllText($Destination,$json)
        return
    }
    # Migrate old portable or owner-bound resources without changing the history folder.
    if ($package.salt) {
        $key=Read-TeamKey ([Convert]::FromBase64String($package.salt)) 'Current team password'
    } elseif ($package.unlock) {
        $key=[Convert]::FromBase64String($package.unlock)
    } else {
        $owner=Join-Path $env:LOCALAPPDATA "HarborCommerce/Team/$id.owner"
        $key=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($owner),$null,'CurrentUser')
        if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($key)) -cne $id) { throw 'Team account mismatch.' }
    }
    $aes=[Security.Cryptography.AesGcm]::new($key,16)
    try {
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
$salt=[Security.Cryptography.RandomNumberGenerator]::GetBytes(16)
$key=Read-TeamKey $salt 'New team password' -ConfirmPassword
$nonce=[Security.Cryptography.RandomNumberGenerator]::GetBytes(12)
$cipher=[byte[]]::new($plain.Length)
$tag=[byte[]]::new(16)
$aes=[Security.Cryptography.AesGcm]::new($key,16)
try {
    $aes.Encrypt($nonce,$plain,$cipher,$tag)
    $resource=@{id=$id;iv=[Convert]::ToBase64String($nonce);box=[Convert]::ToBase64String([byte[]]($cipher+$tag));salt=[Convert]::ToBase64String($salt)} | ConvertTo-Json -Compress
    [IO.File]::WriteAllText($Destination,$resource)
} finally { $aes.Dispose(); [Array]::Clear($plain); [Array]::Clear($key) }
