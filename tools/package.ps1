#Requires -Version 5.1
param([switch]$Internal, [switch]$Local, [switch]$Team, [switch]$Rotate, [switch]$Both, [switch]$ChangePassword)
$ErrorActionPreference='Stop'
if($Both -and ($Team -or $Internal -or $Rotate)){throw 'Use -Both on its own.'}
if(!$Internal -or $Team){$Local=$true}
if($Rotate -and !$Team){throw 'Use -Team with -Rotate.'}
if($ChangePassword -and (!$Team -or $Rotate)){throw 'Use -ChangePassword with -Team only.'}
Set-Location (Join-Path $PSScriptRoot '..')
New-Item -ItemType Directory -Force -Path build,dist | Out-Null
if ($Local -and $Internal) { throw 'Choose one distribution.' }
$folder = if ($Local) { 'build\client' } elseif ($Internal) { 'build\private\offline' } else { 'build\demo' }
if ($Local) { node tools/build.mjs --local } elseif ($Internal) { node tools/build.mjs --internal } else { node tools/build.mjs }
if($LASTEXITCODE){throw 'HTML build failed'}
$v='1.0.4443.33'
if(!(Test-Path 'build\wv\lib\net462\Microsoft.Web.WebView2.Core.dll')){
  $download = Join-Path $PWD ('build/webview2-' + [guid]::NewGuid().ToString('N') + '.zip')
  try {
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$v/microsoft.web.webview2.$v.nupkg" -UseBasicParsing -OutFile $download
    if((Get-FileHash -LiteralPath $download).Hash -ne 'A570CB0767DB31C525040C4F889AA32CEDBD71FF92D5FC2E0E98B85F9530D44B'){throw 'Unexpected SDK package'}
    Expand-Archive -LiteralPath $download -DestinationPath (Join-Path $PWD 'build/wv') -Force
  } finally {
    if(Test-Path -LiteralPath $download){ Remove-Item -LiteralPath $download }
  }
}
$ref='build\wv\lib\net462\Microsoft.Web.WebView2';$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
function Build-DesktopVariant([bool]$PrivateBuild) {
  $mode = if ($Local) { '/define:LOCAL_SYNC' } else { '/define:SNAPSHOT' }
  $shopArgs = if ($Local) { @('/reference:System.Net.Http.dll', '/resource:src\shopify-queries.json,shopify.json', 'src\Shopify.cs') } else { @() }
  $output=Join-Path $folder '梦柒兮工作台.exe'
  if($Local -and !$PrivateBuild){
    New-Item -ItemType Directory -Force -Path 'dist/独立站运营（公开版）' | Out-Null
    $output=Join-Path $PWD 'dist/独立站运营（公开版）/梦柒兮.exe'
  }
  if($PrivateBuild){
    $teamDir=Join-Path $PWD 'dist/独立站运营'
    New-Item -ItemType Directory -Force -Path "$teamDir/历史记录",'build/private' | Out-Null
    $output=Join-Path $teamDir '梦柒兮.exe'
    $mode='/define:LOCAL_SYNC,TEAM_SYNC'
    $resource=Join-Path $PWD ('build/private/'+[guid]::NewGuid().ToString('N')+'.bin')
    $shopArgs+=@("/resource:$resource,team.bin", '/resource:src\team-passwords.json,team-passwords.json', '/reference:System.Security.dll', 'src\Team.cs')
  }
  $target=if($PrivateBuild){"$resource.exe"}else{$output}
  try {
  if($PrivateBuild){ & ./tools/team-resource.ps1 -Existing $output -Rotate:$Rotate -ChangePassword:$ChangePassword -Destination $resource }
  & $csc $mode /nologo /codepage:65001 /target:winexe /platform:x64 /optimize /win32icon:src\app.ico "/out:$target" /reference:System.Web.Extensions.dll "/reference:$ref.Core.dll" "/reference:$ref.WinForms.dll" "/resource:$ref.Core.dll,Microsoft.Web.WebView2.Core.dll" "/resource:$ref.WinForms.dll,Microsoft.Web.WebView2.WinForms.dll" '/resource:build\wv\runtimes\win-x64\native\WebView2Loader.dll,WebView2Loader.dll' "/resource:$folder\梦柒兮工作台.html,index.html" '/resource:build\wv\LICENSE.txt,LICENSE.txt' '/resource:build\wv\NOTICE.txt,NOTICE.txt' @shopArgs src\Desktop.cs
  if($LASTEXITCODE){throw 'Desktop build failed'}
  if($PrivateBuild){[IO.File]::Move($target,$output,$true)}
  } finally {
    if($PrivateBuild -and (Test-Path -LiteralPath $resource)){Remove-Item -LiteralPath $resource}
    if($PrivateBuild -and (Test-Path -LiteralPath $target)){Remove-Item -LiteralPath $target}
  }
  # Ask Explorer to refresh only the rebuilt executable, leaving unrelated icons alone.
  if ($Local) {
    try {
      if (!('MqxExplorerNotify' -as [type])) {
        Add-Type @'
  using System;
  using System.Runtime.InteropServices;
  public static class MqxExplorerNotify {
    [DllImport("shell32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
    public static extern void SHChangeNotify(int evt, uint flags, string path, IntPtr other);
  }
'@
      }
      [MqxExplorerNotify]::SHChangeNotify(0x2000,0x1005,$output,[IntPtr]::Zero)
    } catch { Write-Warning 'Explorer could not refresh the EXE icon.' }
  }
  Get-Item -LiteralPath $output | Select-Object Name,Length
}
if ($Both) {
  Build-DesktopVariant $false
  Build-DesktopVariant $true
  & ./tools/check-pair.ps1
} else {
  Build-DesktopVariant $Team.IsPresent
}
