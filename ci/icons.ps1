# Reuse the cabinet artwork. No hand-drawn Android approximation.
using namespace System.Drawing
using namespace System.Drawing.Drawing2D
param([string]$Assets="$PSScriptRoot/../../../../akimov_cabinet_bot/assets")
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$res="$PSScriptRoot/../res"
New-Item -ItemType Directory -Force "$res/drawable-nodpi","$res/drawable-xxxhdpi"|Out-Null
Copy-Item -LiteralPath "$Assets/web/public/apple-touch-icon.png" -Destination "$res/drawable-nodpi/cabinet_icon.png" -Force

# SystemUI tints the notification alpha mask. Fit the transparent cabinet logo
# into the 24dp box without changing the proportions or drawing another layer.
$logo=[Bitmap]::new((Resolve-Path "$Assets/bot/logo.png").Path)
$mask=[Bitmap]::new(96,96)
$g=[Graphics]::FromImage($mask)
try {
    $left=$logo.Width; $top=$logo.Height; $right=$bottom=-1
    for($y=0;$y -lt $logo.Height;$y++){
        for($x=0;$x -lt $logo.Width;$x++){
            if(!$logo.GetPixel($x,$y).A){continue}
            if($x -lt $left){$left=$x}
            if($y -lt $top){$top=$y}
            if($x -gt $right){$right=$x}
            if($y -gt $bottom){$bottom=$y}
        }
    }
    if($right -lt $left -or $logo.GetPixel(0,0).A){throw 'Expected transparent cabinet logo'}
    $w=$right-$left+1; $h=$bottom-$top+1
    $s=84.0/[Math]::Max($w,$h)
    $g.InterpolationMode=[InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode=[PixelOffsetMode]::HighQuality
    $g.DrawImage($logo,[RectangleF]::new(48-($left+$w/2)*$s,48-($top+$h/2)*$s,$logo.Width*$s,$logo.Height*$s))
    for($y=0;$y -lt 96;$y++){
        for($x=0;$x -lt 96;$x++){
            $mask.SetPixel($x,$y,[Color]::FromArgb($mask.GetPixel($x,$y).A,[Color]::White))
        }
    }
    $mask.Save("$res/drawable-xxxhdpi/vpn_status.png",[Imaging.ImageFormat]::Png)
} finally {
    $g.Dispose()
    $logo.Dispose()
    $mask.Dispose()
}
