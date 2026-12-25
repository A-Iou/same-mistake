<#
  Muxes the silent recording with the aligned narration and burns in the
  subtitles, producing a single H.264 file ready to upload.

    pwsh -File scripts\build-video.ps1 -Ffmpeg <path-to-ffmpeg.exe>

  Requires a full ffmpeg build; the one bundled with Playwright encodes VP8 only
  and has no audio support.
#>
param(
  [Parameter(Mandatory = $true)][string]$Ffmpeg,
  [string]$Video = "demo-recording\demo-desktop.webm",
  [string]$Audio = "demo-recording\demo-narration.wav",
  [string]$Subtitles = "demo-recording\demo-subtitles.ass",
  [string]$Out = "demo-recording\same-mistake-demo.mp4"
)

$ErrorActionPreference = "Stop"
foreach ($f in @($Video, $Audio, $Subtitles)) {
  if (-not (Test-Path $f)) { throw "Missing input: $f" }
}

# The .ass file carries its own PlayRes and styling, so no force_style is needed.
$subsArg = (Resolve-Path $Subtitles).Path -replace '\\', '/' -replace ':', '\:'

& $Ffmpeg -y -i $Video -i $Audio `
  -filter_complex "[0:v]ass='$subsArg'[v]" `
  -map "[v]" -map 1:a `
  -c:v libx264 -preset medium -crf 21 -pix_fmt yuv420p `
  -c:a aac -b:a 128k -ar 44100 `
  -shortest -movflags +faststart $Out

if (Test-Path $Out) {
  $mb = [math]::Round((Get-Item $Out).Length / 1MB, 2)
  Write-Host "Built $Out ($mb MB)"
} else {
  throw "ffmpeg produced no output."
}
