param([switch]$Smoke,[switch]$Release,[switch]$Unsigned,[string]$Version,[string]$Cabinet="$PSScriptRoot/../../../akimov_cabinet_bot/cabinet")
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$env:JAVA_HOME=(Resolve-Path '.tools/jdk-17.0.21.1+2').Path
$env:Path="$env:JAVA_HOME/bin;$PSScriptRoot/.tools/android-15;$env:Path"
$android=(Resolve-Path .tools/android-35/android.jar).Path
function Assert-Built {if($LASTEXITCODE -ne 0){throw "Build step failed with $LASTEXITCODE"}}
if($Release -and $Smoke){throw 'Cannot release a smoke build'}
if($Unsigned -and !$Release){throw 'Unsigned is only for the release signing stage'}
. "$PSScriptRoot/ci/version.ps1"
if(!$Version){$Version=([xml](Get-Content -Raw AndroidManifest.xml)).manifest.versionName}
$code=Get-AndroidVersionCode $Version
Write-Output "Building $Version ($code)"
$variant=if($Smoke){'smoke'}elseif($Release){'release'}else{'debug'}
$dir="out/$variant"
$pkg=if($Smoke){'bid.akimov.vpn.smoke'}else{'bid.akimov.vpn'}
# Vite chunks have hashed names. Keep old chunks and obsolete Java classes out of subsequent APKs.
foreach($path in 'out',$dir,"$dir/assets","$dir/classes","$dir/gen","$dir/dex"){
 if(!(Test-Path -LiteralPath $path)){continue}
 $item=Get-Item -LiteralPath $path -Force
 $expected=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot $path))
 if($item.FullName -ne $expected -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){
   throw "Unexpected build directory $path"
 }
 if($path -in 'out',$dir){continue}
 if(Get-ChildItem -LiteralPath $item.FullName -Attributes ReparsePoint -Recurse -Force){throw "Link in build directory $path"}
 Remove-Item -LiteralPath $item.FullName -Force -Recurse
}
New-Item -ItemType Directory -Force "$dir/classes","$dir/dex","$dir/assets" | Out-Null
if($Smoke){node web/build.cjs $Cabinet "$dir/assets/www" $variant;Assert-Built}
else{
 & "$PSScriptRoot/web/integrity.ps1"
 tar.exe -xf web/interface.zip -C "$dir/assets";Assert-Built
}
Copy-Item .tools/geoip.dat,.tools/geosite.dat "$dir/assets/"
Copy-Item notices -Destination "$dir/assets/" -Recurse -Force
aapt2.exe compile --no-crunch --dir res -o "$dir/r.zip";Assert-Built
aapt2.exe link -o "$dir/base.apk" --manifest AndroidManifest.xml --replace-version --version-name $Version --version-code $code --rename-manifest-package $pkg -I $android --java "$dir/gen" "$dir/r.zip";Assert-Built
$files=@(Get-ChildItem src,"$dir/gen" -Filter *.java -Recurse -File | ForEach-Object FullName)
if($Smoke){$files+=(Resolve-Path tests/Fixture.java).Path}else{$files+=(Resolve-Path prod/Fixture.java).Path}
javac.exe -encoding UTF-8 -source 8 -target 8 -bootclasspath "$android;.tools/android-15/core-lambda-stubs.jar" -cp .tools/classes.jar -d "$dir/classes" $files;Assert-Built
jar.exe cf "$dir/java.jar" -C "$dir/classes" .;Assert-Built
d8.bat --min-api 28 --lib $android --output "$dir/dex" "$dir/java.jar" .tools/classes.jar;Assert-Built
$abis=if($Smoke){@('x86_64')}else{@('arm64-v8a','armeabi-v7a','x86_64','x86')}
foreach($abi in $abis){
 New-Item -ItemType Directory -Force "$dir/dex/lib/$abi"|Out-Null
 Copy-Item ".tools/jni/$abi/libgojni.so" "$dir/dex/lib/$abi"
}
jar.exe uf "$dir/base.apk" -C "$dir/dex" . -C "$dir" assets;Assert-Built
zipalign.exe -f -P 16 4 "$dir/base.apk" "$dir/aligned.apk";Assert-Built
if($Unsigned){return}
if($Release){
 & "$PSScriptRoot/ci/sign.ps1" -Version $Version
 return
}
$key='.tools/local-debug.jks'
if(!(Test-Path $key)){
 keytool.exe -genkeypair -keystore $key -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 3072 -dname "CN=Android Debug" -validity 3650;Assert-Built
}
$out="out/akimov-vpn-$variant.apk"
apksigner.bat sign --ks $key --ks-pass pass:android --out $out "$dir/aligned.apk";Assert-Built
apksigner.bat verify --verbose $out;Assert-Built
Get-FileHash $out|Format-List
