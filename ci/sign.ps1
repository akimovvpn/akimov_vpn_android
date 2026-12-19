param([Parameter(Mandatory)][string]$Version)
$ErrorActionPreference='Stop'
Set-Location "$PSScriptRoot/.."
. "$PSScriptRoot/version.ps1"
$code=Get-AndroidVersionCode $Version
$env:JAVA_HOME=(Resolve-Path '.tools/jdk-17.0.21.1+2').Path
$env:Path="$env:JAVA_HOME/bin;$PWD/.tools/android-15;$env:Path"
$base='out/release/aligned.apk'
$badging=aapt2.exe dump badging $base
if($LASTEXITCODE -or !$badging[0].StartsWith("package: name='bid.akimov.vpn' versionCode='$code' versionName='$Version' ")){throw 'Invalid package or version'}
foreach($abi in 'arm64-v8a','armeabi-v7a','x86','x86_64'){
 if(!($badging -like "native-code:*'$abi'*")){throw "Missing $abi"}
}
if(!$env:AKIMOV_STORE_PASSWORD){throw 'Missing signing password'}
$dest='out/distribution'
New-Item -ItemType Directory -Force $dest|Out-Null
$name="akimov-vpn-$Version.apk"
$apk="$dest/$name"
$store=$env:AKIMOV_KEYSTORE
$tempKey=$null
try{
 if($env:ANDROID_KEYSTORE_BASE64){
    $tempKey=Join-Path ([IO.Path]::GetTempPath()) ("android-"+[guid]::NewGuid().ToString()+".p12")
    [IO.File]::WriteAllBytes($tempKey,[Convert]::FromBase64String($env:ANDROID_KEYSTORE_BASE64))
    $store=$tempKey
    Remove-Item Env:ANDROID_KEYSTORE_BASE64
 }
 if(!$store){throw 'Missing signing keystore'}
 apksigner.bat sign --ks $store --ks-key-alias akimov-android --ks-pass env:AKIMOV_STORE_PASSWORD --v4-signing-enabled false --out $apk $base
 if($LASTEXITCODE){throw 'Signing failed'}
}finally{
 if($tempKey -and (Test-Path -LiteralPath $tempKey)){Remove-Item -LiteralPath $tempKey -Force}
}
$certs=apksigner.bat verify --print-certs $apk
if($LASTEXITCODE){throw 'Invalid APK signature'}
$cert=$certs|Select-String '^Signer #1 certificate SHA-256 digest: ([0-9a-f]{64})$'
if(!$cert){throw 'No signing certificate'}
$sha=$cert.Matches[0].Groups[1].Value.ToUpper()
if($sha -ne (Get-Content 'ci/signing.sha256' -Raw).Trim()){throw 'Unexpected Android signing certificate'}
$fingerprint=$sha -replace '(..)(?!$)','$1:'
$link=@{relation=@('delegate_permission/common.handle_all_urls');target=@{namespace='android_app';package_name='bid.akimov.vpn';sha256_cert_fingerprints=@($fingerprint)}}
ConvertTo-Json -InputObject @($link) -Depth 6 |Set-Content -Encoding utf8 "$dest/assetlinks.json"
$hash=(Get-FileHash $apk).Hash.ToLower()
"$hash  $name"|Set-Content -Encoding ascii "$apk.sha256"
Write-Output "Signed $name (code $code) SHA-256 $hash"
