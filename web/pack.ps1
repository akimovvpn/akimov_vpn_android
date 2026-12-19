param([string]$Cabinet="$PSScriptRoot/../../../../akimov_cabinet_bot/cabinet")
$ErrorActionPreference='Stop'
Set-Location "$PSScriptRoot/.."
$dest='out/vendor/assets'
node web/build.cjs $Cabinet "$dest/www" release
if($LASTEXITCODE){throw 'Cabinet build failed'}
$bad=Get-ChildItem -Recurse -File -Force $dest | Where-Object Extension -NotIn '.js','.css','.txt','.woff2','.ttf','.svg','.webp','.png','.html'
if($bad){throw 'Unexpected file in cabinet bundle'}
if(Get-ChildItem -Recurse -File -Filter '*.js' $dest| Select-String -List -Pattern 'test.invalid/fixture|smoke@example.invalid|sourceMappingURL=data:|-----BEGIN PRIVATE KEY-----'){throw 'Invalid mobile bundle'}
tar.exe -a -cf web/interface.zip -C $dest www notices
if($LASTEXITCODE){throw 'Cannot package mobile bundle'}
& "$PSScriptRoot/integrity.ps1" -Update
