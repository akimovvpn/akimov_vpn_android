param([switch]$Update)
$ErrorActionPreference='Stop'
$manifest=Join-Path $PSScriptRoot 'interface.sha256'
$expected=foreach($file in 'build.cjs','mobile.css','mobile.tsx','options.tsx','interface.zip'){
    $path=Join-Path $PSScriptRoot $file
    if($file.EndsWith('.zip')){$sha=(Get-FileHash $path).Hash}
    else{
        $data=[Text.Encoding]::UTF8.GetBytes([IO.File]::ReadAllText($path).Replace([string][char]13,''))
        $sha=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($data))
    }
    "$sha  $file"
}
if($Update){$expected | Set-Content -Encoding ascii $manifest}
elseif(Compare-Object $expected (Get-Content -LiteralPath $manifest)){throw 'Stale mobile assets. Run ./web/pack.ps1 with the cabinet checkout.'}
