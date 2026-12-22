$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$icoPath = Join-Path $PSScriptRoot "app.ico"
$bytes = [System.IO.File]::ReadAllBytes($icoPath)
if ($bytes.Length -lt 22 -or $bytes[0] -ne 0 -or $bytes[1] -ne 0 -or $bytes[2] -ne 1 -or $bytes[3] -ne 0) {
  throw "Source icon is not a valid Windows ICO file."
}

$count = [BitConverter]::ToUInt16($bytes, 4)
$bestOffset = 0
$bestLength = 0
$bestPixels = 0
for ($i = 0; $i -lt $count; $i++) {
  $entry = 6 + (16 * $i)
  $w = [int]$bytes[$entry]
  $h = [int]$bytes[$entry + 1]
  if ($w -eq 0) { $w = 256 }
  if ($h -eq 0) { $h = 256 }
  $length = [BitConverter]::ToUInt32($bytes, $entry + 8)
  $offset = [BitConverter]::ToUInt32($bytes, $entry + 12)
  $pixels = $w * $h
  if ($pixels -gt $bestPixels -and $offset + $length -le $bytes.Length) {
    $bestPixels = $pixels
    $bestOffset = [int]$offset
    $bestLength = [int]$length
  }
}
if ($bestLength -le 0) { throw "No valid image frame found in source icon." }

$frameBytes = [byte[]]$bytes[$bestOffset..($bestOffset + $bestLength - 1)]
$sourceStream = [System.IO.MemoryStream]::new($frameBytes)
$sourceImage = [System.Drawing.Image]::FromStream($sourceStream)
$bitmap = [System.Drawing.Bitmap]::new(256, 256, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.Clear([System.Drawing.Color]::Transparent)
$graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$graphics.DrawImage($sourceImage, 0, 0, 256, 256)

$pngStream = [System.IO.MemoryStream]::new()
$bitmap.Save($pngStream, [System.Drawing.Imaging.ImageFormat]::Png)
$png = $pngStream.ToArray()

# Write a standards-compliant single-frame 256x256 ICO containing PNG data.
$out = [System.IO.MemoryStream]::new()
$writer = [System.IO.BinaryWriter]::new($out)
$writer.Write([UInt16]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]1)
$writer.Write([Byte]0)
$writer.Write([Byte]0)
$writer.Write([Byte]0)
$writer.Write([Byte]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]32)
$writer.Write([UInt32]$png.Length)
$writer.Write([UInt32]22)
$writer.Write($png)
$writer.Flush()
[System.IO.File]::WriteAllBytes($icoPath, $out.ToArray())

$writer.Dispose(); $out.Dispose(); $pngStream.Dispose()
$graphics.Dispose(); $bitmap.Dispose(); $sourceImage.Dispose(); $sourceStream.Dispose()
Write-Host "Prepared 256x256 AgingSense Windows icon."
