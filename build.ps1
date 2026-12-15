$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$base='dist/cn.psml.studio'
if(Test-Path $base){throw 'Move the previous dist/cn.psml.studio folder before building.'}
New-Item "$base/CSXS","$base/icons" -ItemType Directory | Out-Null
Copy-Item app.js,index.html,host.jsx,service.ps1 $base
Copy-Item manifest.xml "$base/CSXS"
foreach($theme in 'dark','light'){
 foreach($suffix in '.png','@2X.png','_x2.png','.svg'){
  Copy-Item "$theme$suffix" "$base/icons"
 }
}
Compress-Archive -Path $base -DestinationPath dist/Yiyu-3.0.2.zip
