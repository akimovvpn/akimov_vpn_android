$ErrorActionPreference='Stop'
. "$PSScriptRoot/version.ps1"
foreach($pair in @(@('0.1.0',1000),@('0.1.1',1001),@('0.1.10',1010),@('0.999.999',999999),@('1.0.0',1000000))){
    if((Get-AndroidVersionCode $pair[0]) -ne $pair[1]){throw 'Wrong Android version code'}
}
foreach($bad in 'v0.1.0','0.1','0.01.0','0.0.0','0.1.0-beta','2100.0.0','0.2.1000','0.1.0/extra'){
    $rejected=$false
    try {Get-AndroidVersionCode $bad | Out-Null} catch {$rejected=$true}
    if(!$rejected){throw "Accepted invalid tag $bad"}
}
$manifest=([xml](Get-Content -Raw "$PSScriptRoot/../AndroidManifest.xml")).manifest
if([int]$manifest.versionCode -ne (Get-AndroidVersionCode $manifest.versionName)){throw 'Invalid default version'}
Write-Output 'Version tests OK'
