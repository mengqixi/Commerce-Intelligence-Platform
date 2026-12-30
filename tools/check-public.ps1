#Requires -Version 7.4
# Run after staging. Compare bytes without printing any credential or business values.
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    $exe = 'dist/独立站运营（公开版）/梦柒兮.exe'
    $tracked = @(git -c core.quotepath=false ls-files)
    if ($LASTEXITCODE -or ($tracked.Where({$_ -like 'dist/*'}) -join '') -cne $exe) {
        throw 'Only the public Windows EXE may be staged under dist.'
    }
    if ($tracked -match '(^|/)(历史记录|独立站运营|private|build|.*团队版.*)/|\.(xlsx|csv|pem|key|device|owner|bin|dmg|zip)$') {
        throw 'Unexpected private file in Git index.'
    }
    if ($tracked -match '(^|/)team-passwords\.json$|团队版密码表.*\.docx$') { throw 'Team login file in Git index.' }
    $staged = git rev-parse ":$exe"
    if (!$staged -or $staged -ne (git hash-object -- $exe)) { throw 'Stage the verified public build.' }
    $assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes((Resolve-Path -LiteralPath $exe)))
    $expected = @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll',
                  'WebView2Loader.dll','index.html','LICENSE.txt','NOTICE.txt','shopify.json')
    if (Compare-Object $expected $assembly.GetManifestResourceNames()) { throw 'Unexpected EXE resources.' }
    foreach ($item in @{'index.html'='build/client/梦柒兮工作台.html';'shopify.json'='src/shopify-queries.json'}.GetEnumerator()) {
        $stream = $assembly.GetManifestResourceStream($item.Key)
        try { $hash = (Get-FileHash -InputStream $stream).Hash } finally { $stream.Dispose() }
        if ($hash -ne (Get-FileHash -LiteralPath $item.Value).Hash) { throw 'Embedded resource mismatch.' }
    }
    $page = Get-Content -LiteralPath 'build/client/梦柒兮工作台.html' -Raw
    if ($page -match 'const packed = Uint8Array|function openReport\(|BEGIN PRIVATE KEY-----|shpss_[a-z0-9]{16}|[\w.-]+@[\w.-]+\.gserviceaccount\.com') {
        throw 'Possible snapshot or embedded credentials.'
    }
    $portableMarker = '"unlock"\s*:\s*"[A-Za-z0-9+/]{43}="'
    if ($page -match $portableMarker) { throw 'Portable team payload in public client.' }
    git grep --cached -a -q -E -e '"unlock"[[:space:]]*:[[:space:]]*"[A-Za-z0-9+/]{43}="' --
    if ($LASTEXITCODE -ne 1) { throw 'Portable resource scan failed or matched a team credential.' }
    git grep --cached -a -q -E -e '"box"[[:space:]]*:[[:space:]]*"[A-Za-z0-9+/]{200,}' --
    if ($LASTEXITCODE -ne 1) { throw 'Protected team resource in public files or scan failed.' }
    git grep --cached -a -q -E -e 'shp(ss|at|ca|pa)_[a-zA-Z0-9]{16,}|-----BEGIN (RSA )?PRIVATE KEY-----|[[:alnum:]._-]+@[[:alnum:]._-]+\.gserviceaccount\.com' --
    if ($LASTEXITCODE -ne 1) { throw 'Credential scan failed or found a potential secret.' }
    Write-Host 'PASS: staged distribution, resource allowlist, public client bytes and credential markers.'
} finally {
    Pop-Location
}
