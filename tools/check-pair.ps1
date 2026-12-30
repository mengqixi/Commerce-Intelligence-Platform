#Requires -Version 7.4
$ErrorActionPreference = 'Stop'
function Read-DesktopResources([string]$Folder) {
    $path = Join-Path $PSScriptRoot "../dist/$Folder/梦柒兮.exe"
    $assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($path))
    $version = (Get-Content -LiteralPath "$PSScriptRoot/../package.json" -Raw | ConvertFrom-Json).version
    if ($assembly.GetName().Version.ToString(3) -ne $version) { throw 'Desktop version mismatch.' }
    $hashes = @{}
    foreach ($name in $assembly.GetManifestResourceNames()) {
        if ($name -eq 'team.bin') {
            $reader=[IO.StreamReader]::new($assembly.GetManifestResourceStream($name))
            try { $package=$reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
            if ($package.unlock -or $package.deviceKey -or [Convert]::FromBase64String($package.salt).Length -ne 16) {
                throw 'Team authorization must be password protected.'
            }
        }
        $stream = $assembly.GetManifestResourceStream($name)
        try { $hashes[$name] = (Get-FileHash -InputStream $stream).Hash }
        finally { $stream.Dispose() }
    }
    return $hashes
}
$public = Read-DesktopResources '独立站运营（公开版）'
$team = Read-DesktopResources '独立站运营'
if ($public.ContainsKey('team.bin') -or $public.ContainsKey('team-passwords.json') -or !$team.ContainsKey('team.bin') -or !$team.ContainsKey('team-passwords.json')) {
    throw 'Invalid authorization packaging.'
}
$team.Remove('team.bin')
$team.Remove('team-passwords.json')
if (!$public['index.html'] -or !$public['shopify.json'] -or $public.Count -ne $team.Count) {
    throw 'Resource list mismatch.'
}
foreach ($name in $public.Keys) {
    if ($public[$name] -ne $team[$name]) { throw "Desktop resource mismatch: $name" }
}
Write-Host 'PASS: version, embedded client, queries and runtime match. Only team includes team.bin.'
