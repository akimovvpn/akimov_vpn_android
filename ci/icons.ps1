# Regenerate the Android bitmaps with PowerShell 7 on Windows.
# Use the same silhouette on devices showing the launcher and those tinting the small icon.
using namespace System.Drawing
using namespace System.Drawing.Drawing2D
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$dir=New-Item -ItemType Directory -Force "$PSScriptRoot/../res/drawable-xxxhdpi"
function Write-AkimovMark([string]$name,[int]$pixels,[float]$scale,[Color]$color) {
    $canvas=[Bitmap]::new($pixels,$pixels)
    $g=[Graphics]::FromImage($canvas)
    $pen=[Pen]::new($color,5.5)
    $brush=[SolidBrush]::new($color)
    try {
        $g.SmoothingMode=[SmoothingMode]::AntiAlias
        $g.TranslateTransform($pixels/2,$pixels/2)
        $g.ScaleTransform($scale,$scale)
        $pen.StartCap=$pen.EndCap=[LineCap]::Round
        # Separate the four strokes and dot even after the notification shade downsamples them.
        $g.DrawLine($pen,-19,14,-15,1)
        $g.DrawLine($pen,-8,14,-0.5,-10.5)
        $g.DrawLine($pen,7,1,11.6,-14)
        $g.DrawLine($pen,14,14,20,-5.6)
        $g.FillEllipse($brush,0.25,11.25,5.5,5.5)
        $canvas.Save((Join-Path $dir "$name.png"),[Imaging.ImageFormat]::Png)
    } finally {
        $g.Dispose()
        $canvas.Dispose()
        $pen.Dispose()
        $brush.Dispose()
    }
}
Write-AkimovMark akimov_mark 432 5 ([Color]::FromArgb(173,250,198))
Write-AkimovMark vpn_status 96 1.94 ([Color]::White)
