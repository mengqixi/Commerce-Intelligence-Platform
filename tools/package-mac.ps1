#Requires -Version 7.4
param([Parameter(Mandatory)][long]$Run)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
$work = $null
$secret = $null
try {
    $repo = 'mengqixi/Commerce-Intelligence-Platform'
    $job = gh run view $Run --repo $repo --json headSha,conclusion,workflowName,jobs | ConvertFrom-Json
    if ($LASTEXITCODE -or $job.conclusion -ne 'success' -or $job.workflowName -ne 'Build Mac local apps' -or
        $job.jobs.Count -ne 2 -or $job.jobs.conclusion -ne 'success') {
        throw 'Expected two successful Mac builds.'
    }
    git diff --quiet $job.headSha -- src package.json package-lock.json tools/build.mjs tools/mac-image.py .github/workflows/mac.yml
    if ($LASTEXITCODE) { throw 'Local sources and Mac build revision do not match.' }
    $logs = gh run view $Run --repo $repo --log
    $nativePasses = @($logs -match 'Z PASS: WebKit, crypto').Count
    $crossArmPasses = @($logs -match 'Cross-built arm64: verified Mach-O architecture and signature only').Count
    if ($LASTEXITCODE -or !(($nativePasses -eq 4) -or ($nativePasses -eq 2 -and $crossArmPasses -ge 1))) {
        throw 'Mac builds must pass native tests, or pass Intel native tests with two verified arm64 cross-builds.'
    }
    $team = (Resolve-Path -LiteralPath 'dist/独立站运营/梦柒兮.exe').Path
    $app = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($team))
    foreach ($entry in @{'team-passwords.json'='src/team-passwords.json'; 'index.html'='build/client/梦柒兮工作台.html'}.GetEnumerator()) {
        $stream = $app.GetManifestResourceStream($entry.Key)
        if (!$stream) { throw "Missing Windows resource: $($entry.Key)" }
        try {
            if ((Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash -LiteralPath $entry.Value).Hash) {
                throw "Windows resource mismatch: $($entry.Key)"
            }
        } finally { $stream.Dispose() }
    }
    $private = (Resolve-Path -LiteralPath 'build/private').Path
    $work = (New-Item -ItemType Directory -Path (Join-Path $private ([guid]::NewGuid().ToString('N')))).FullName
    $targets = [ordered]@{'arm64'='Apple 芯片'; 'x86_64'='Intel'}
    foreach ($cpu in $targets.Keys) {
        $file = "MQX-$cpu.dmg"
        gh run download $Run --repo $repo --name "MQX-$cpu" --dir $work
        if ($LASTEXITCODE) { throw "Failed to download $cpu." }
        $hash = (Get-FileHash -LiteralPath (Join-Path $work $file)).Hash
        if (@($logs -match "Z $hash  $([regex]::Escape($file))\s*$").Count -ne 1) {
            throw "Mac image checksum mismatch for $cpu."
        }
    }
    $secret = Join-Path $private "$([guid]::NewGuid().ToString('N')).bin"
    & ./tools/team-resource.ps1 -Existing $team -Destination $secret
    foreach ($cpu in $targets.Keys) {
        python tools/mac-image.py team (Join-Path $work "MQX-$cpu.dmg") (Join-Path $work "$cpu.dmg") $secret
        if ($LASTEXITCODE) { throw "Failed to verify $cpu." }
    }
    foreach ($cpu in $targets.Keys) {
        $folder = "dist/独立站运营（Mac $($targets[$cpu])）"
        if (!(Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder | Out-Null }
        $out = Join-Path $folder '梦柒兮.dmg'
        $src = Join-Path $work "$cpu.dmg"
        $expected = (Get-FileHash -LiteralPath $src).Hash
        Move-Item -LiteralPath $src -Destination $out -Force
        if ((Get-FileHash -LiteralPath $out).Hash -ne $expected) { throw "Final checksum mismatch for $cpu." }
        Write-Host "Verified $out"
    }
} finally {
    if ($secret -and (Test-Path -LiteralPath $secret)) { Remove-Item -LiteralPath $secret }
    if ($work -and (Split-Path $work -Parent) -eq $private -and (Split-Path $work -Leaf) -match '^[a-f0-9]{32}$') {
        foreach ($file in 'MQX-arm64.dmg','MQX-x86_64.dmg','arm64.dmg','x86_64.dmg') {
            $path = Join-Path $work $file
            if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path }
        }
        [IO.Directory]::Delete($work)
    }
    Pop-Location
}
