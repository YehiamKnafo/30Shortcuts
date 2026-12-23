  Add-Type -AssemblyName System.Drawing

    function New-RoundedRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
        $path = New-Object System.Drawing.Drawing2D.GraphicsPath
        $d = $r * 2
        $path.AddArc($x, $y, $d, $d, 180, 90)
        $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
        $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
        $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
        $path.CloseFigure()
        return $path
    }

    function Render-GrayIcon([int]$size, [string]$outPath) {
        $bmp = [System.Drawing.Bitmap]::new($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
        $g.Clear([System.Drawing.Color]::Transparent)

        $pad = if ($size -eq 16) { [float]0.5 } else { [float][Math]::Max(1, [Math]::Round($size * 0.04)) }
        $box = [float]($size - 2 * $pad)
        $radius = [float]($box * 0.24)

        $bgPath = New-RoundedRectPath $pad $pad $box $box $radius
        $grad = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
            [System.Drawing.PointF]::new($pad, $pad),
            [System.Drawing.PointF]::new($pad + $box, $pad + $box),
            [System.Drawing.Color]::FromArgb(255, 166, 166, 166),
            [System.Drawing.Color]::FromArgb(255, 140, 140, 140)
        )
        $g.FillPath($grad, $bgPath)

        if ($size -ge 48) {
            $tileBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(28, 255, 255, 255))
            $tileGap = [float]($box * 0.08)
            $tileMargin = [float]($box * 0.14)
            $tileSize = [float](($box - 2 * $tileMargin - $tileGap) / 2.0)
            $tileRadius = [float]($tileSize * 0.24)
            for ($row = 0; $row -lt 2; $row++) {
                for ($col = 0; $col -lt 2; $col++) {
                    $tx = [float]($pad + $tileMargin + $col * ($tileSize + $tileGap))
                    $ty = [float]($pad + $tileMargin + $row * ($tileSize + $tileGap))
                    $tp = New-RoundedRectPath $tx $ty $tileSize $tileSize $tileRadius
                    $g.FillPath($tileBrush, $tp)
                    $tp.Dispose()
                }
            }
            $tileBrush.Dispose()
        }

        $strokeWidth = [float]([Math]::Max(1, $size * 0.02))
        $borderPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(65, 255, 255, 255), $strokeWidth)
        $borderPath = New-RoundedRectPath ($pad + $strokeWidth / 2) ($pad + $strokeWidth / 2) ($box - $strokeWidth) ($box- $strokeWidth) ($radius - $strokeWidth / 2)
        $g.DrawPath($borderPen, $borderPath)
        $borderPath.Dispose()
        $borderPen.Dispose()

        $fontSize = if ($size -eq 16) { [float]9.2 } elseif ($size -eq 48) { [float]24.0 } else { [float]64.0 }
        $font = [System.Drawing.Font]::new("Segoe UI", $fontSize, [System.Drawing.FontStyle]::Bold,
        [System.Drawing.GraphicsUnit]::Pixel)
        $sf = [System.Drawing.StringFormat]::new()
        $sf.Alignment = [System.Drawing.StringAlignment]::Center
        $sf.LineAlignment = [System.Drawing.StringAlignment]::Center

        $rect = [System.Drawing.RectangleF]::new($pad, [float]($pad + ($box * 0.03)), $box, $box)

        if ($size -ge 48) {
            $shadowBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(55, 0, 0, 0))
            $shadowRect = [System.Drawing.RectangleF]::new($rect.X, [float]($rect.Y + ($size * 0.025)), $rect.Width,
            $rect.Height)
            $g.DrawString("30", $font, $shadowBrush, $shadowRect, $sf)
            $shadowBrush.Dispose()
        }

        $textBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
        $g.DrawString("30", $font, $textBrush, $rect, $sf)

        $textBrush.Dispose()
        $sf.Dispose()
        $font.Dispose()
        $grad.Dispose()
        $bgPath.Dispose()
        $g.Dispose()

        $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
    }

    Render-GrayIcon 16 "./gray16.png"
    # Render-GrayIcon 48 "icons/gray48.png"
    # Render-GrayIcon 128 "icons/gray128.png"