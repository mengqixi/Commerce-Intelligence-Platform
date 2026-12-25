#Requires -Version 5.1
param([string]$CredentialFile, [switch]$FromCache, [switch]$HtmlOnly)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
$oldPath = $env:PYTHONPATH
$oldUtf8 = $env:PYTHONUTF8
$oldKey = $env:GOOGLE_APPLICATION_CREDENTIALS
try {
  Write-Host "PowerShell $($PSVersionTable.PSVersion)"
  $env:PYTHONUTF8 = '1'
  if (Test-Path -LiteralPath 'build/google-test-libs') {
    $env:PYTHONPATH = (Resolve-Path -LiteralPath 'build/google-test-libs').Path
  }
  if (!(Test-Path -LiteralPath 'node_modules/esbuild')) { throw 'Run npm ci in the project root first.' }
  if (!$HtmlOnly -and (Test-Path -LiteralPath 'build/private/offline/梦柒兮工作台.exe')) {
    $stream = [IO.File]::Open((Resolve-Path -LiteralPath 'build/private/offline/梦柒兮工作台.exe').Path,'Open','ReadWrite','None')
    $stream.Dispose()
  }
  if (!$FromCache) {
    if ($CredentialFile) {
      $env:GOOGLE_APPLICATION_CREDENTIALS = (Resolve-Path -LiteralPath $CredentialFile).Path
    } elseif (Test-Path -LiteralPath 'build/private/credential-path.txt') {
      $env:GOOGLE_APPLICATION_CREDENTIALS = (Get-Content -Raw -Encoding UTF8 -LiteralPath 'build/private/credential-path.txt').Trim()
    }
    if (!$env:GOOGLE_APPLICATION_CREDENTIALS -or !(Test-Path -LiteralPath $env:GOOGLE_APPLICATION_CREDENTIALS -PathType Leaf)) {
      throw '请用 -CredentialFile 指定本机服务账号 JSON 文件路径。'
    }
    python tools/sync.py
    if ($LASTEXITCODE) { throw '读取失败，原交付文件未更新。' }
    if ($CredentialFile) {
      Set-Content -LiteralPath 'build/private/credential-path.txt' -Value $env:GOOGLE_APPLICATION_CREDENTIALS -Encoding UTF8
    }
  }
  if ($HtmlOnly) {
    node tools/build.mjs --internal
    if ($LASTEXITCODE) { throw 'HTML build failed' }
  } else {
    & ./tools/package.ps1 -Internal
  }
  Write-Host '内部报表已生成，请打开 build/private/offline 下的新文件。'
} finally {
  $env:GOOGLE_APPLICATION_CREDENTIALS = $oldKey
  $env:PYTHONPATH = $oldPath
  $env:PYTHONUTF8 = $oldUtf8
  Pop-Location
}
