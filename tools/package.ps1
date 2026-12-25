#Requires -Version 5.1
param([switch]$Internal, [switch]$Local)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
New-Item -ItemType Directory -Force -Path build,dist | Out-Null
if ($Local -and $Internal) { throw 'Choose one distribution.' }
$folder = if ($Local) { 'dist\本机版' } elseif ($Internal) { 'dist\内部版' } else { 'dist' }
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
Add-Type -AssemblyName System.Drawing
$bmp=[Drawing.Bitmap]::new(64,64);$g=[Drawing.Graphics]::FromImage($bmp);$g.SmoothingMode='AntiAlias';$g.Clear([Drawing.Color]::FromArgb(16,121,98));$pen=[Drawing.Pen]::new([Drawing.Color]::White,3.3);$pen.LineJoin='Round';$g.DrawPolygon($pen,[Drawing.Point[]]@('15,24','49,24','52,51','12,51'))
$g.DrawArc($pen,23,12,18,22,180,180);$g.DrawLines($pen,[Drawing.Point[]]@('25,33','32,40','39,33'))
$ico=[Drawing.Icon]::FromHandle($bmp.GetHicon());$stream=[IO.File]::Create((Join-Path $PWD 'build/harbor.ico'));$ico.Save($stream);$stream.Close();$ico.Dispose();$g.Dispose();$bmp.Dispose()
$ref='build\wv\lib\net462\Microsoft.Web.WebView2';$csc="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$mode = if ($Local) { '/define:LOCAL_SYNC' } else { '/define:SNAPSHOT' }
$shopArgs = if ($Local) { @('/reference:System.Net.Http.dll', '/resource:src\shopify-queries.json,shopify.json', 'src\Shopify.cs') } else { @() }
& $csc $mode /nologo /target:winexe /platform:x64 /optimize /win32icon:build\harbor.ico "/out:$folder\梦柒兮工作台.exe" /reference:System.Web.Extensions.dll "/reference:$ref.Core.dll" "/reference:$ref.WinForms.dll" "/resource:$ref.Core.dll,Microsoft.Web.WebView2.Core.dll" "/resource:$ref.WinForms.dll,Microsoft.Web.WebView2.WinForms.dll" '/resource:build\wv\runtimes\win-x64\native\WebView2Loader.dll,WebView2Loader.dll' "/resource:$folder\梦柒兮工作台.html,index.html" '/resource:build\wv\LICENSE.txt,LICENSE.txt' '/resource:build\wv\NOTICE.txt,NOTICE.txt' @shopArgs src\Desktop.cs
if($LASTEXITCODE){throw 'Desktop build failed'}
Get-ChildItem -LiteralPath $folder -File | Select-Object Name,Length
