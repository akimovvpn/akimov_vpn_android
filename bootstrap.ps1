$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force .tools | Out-Null
Set-Location .tools
function Get-VerifiedDependency($name,$url,$sha){
 if(!(Test-Path $name)){curl.exe -fsSL --retry 3 $url -o $name}
 if((Get-FileHash $name).Hash -ne $sha){throw "Checksum mismatch for $name"}
 if($name.EndsWith('.zip')){tar.exe -xf $name;if($LASTEXITCODE){throw $name}}
}
Get-VerifiedDependency 'jdk.zip' 'https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.21.1%2B2/OpenJDK17U-jdk_x64_windows_hotspot_17.0.21.1_2.zip' 'eafba0944f777abdc74d5aad16049c9b5a1275b6ce99e2939ba9f7f3e6f08c87'
Get-VerifiedDependency 'platform.zip' 'https://dl.google.com/android/repository/platform-35_r02.zip' '0988CACAD01B38A18A47BAC14A0695F246BC76C1B06C0EEB8EB0DC825AB0C8E0'
Get-VerifiedDependency 'tools.zip' 'https://dl.google.com/android/repository/build-tools_r35.0.1_windows.zip' '79748CB4AB64B61FA678AF21639985C7E394D874A4E31F082F4026D5C57E01A3'
Get-VerifiedDependency 'libxray.zip' 'https://github.com/XTLS/libXray/releases/download/v26.11.9/libxray-android.zip' '1b1aa12124a7112af983a6cea74c77f27aadc6b650acf3c5a57019619ba9fa48'
tar.exe -xf libxray-android/libXray.aar
if($LASTEXITCODE){throw 'libXray'}
$geo='https://github.com/Loyalsoldier/v2ray-rules-dat/releases/download/202612182203'
Get-VerifiedDependency 'geoip.dat' "$geo/geoip.dat" 'CCFFAF79D3D76E0474EBDF5C9ABC33CD6912F68A22898ABDDF32C8C063F0EEEF'
Get-VerifiedDependency 'geosite.dat' "$geo/geosite.dat" 'C2CA0B42B2589DC224DB3C9D7EDC98C724B27E728B54207866A0689383B3A174'
