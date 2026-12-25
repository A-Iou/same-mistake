<#
  Synthesises one WAV per narration line with the Windows speech engine, so the
  recorder can hold each beat for exactly as long as its line takes to speak.
  No network and no API key involved.

    powershell -ExecutionPolicy Bypass -File scripts\synth-narration.ps1
#>
param(
  [string]$Config = "scripts\narration.json",
  [string]$OutDir = "demo-recording\voice"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech

$cfg = Get-Content $Config -Raw | ConvertFrom-Json
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$available = $synth.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }
if ($available -contains $cfg.voice) {
  $synth.SelectVoice($cfg.voice)
} else {
  # Fall back to any English voice rather than narrating in another language.
  $english = $synth.GetInstalledVoices() |
    Where-Object { $_.VoiceInfo.Culture.Name -like "en*" } |
    Select-Object -First 1
  if (-not $english) { throw "No English voice installed." }
  $synth.SelectVoice($english.VoiceInfo.Name)
  Write-Host "Voice '$($cfg.voice)' not found; using '$($english.VoiceInfo.Name)'."
}
$synth.Rate = $cfg.rate

foreach ($line in $cfg.lines) {
  $path = Join-Path (Resolve-Path $OutDir) "$($line.key).wav"
  $synth.SetOutputToWaveFile($path)
  $synth.Speak($line.text)
  $synth.SetOutputToNull()
  $size = [math]::Round((Get-Item $path).Length / 1KB)
  Write-Host "$($line.key): $size KB"
}

$synth.Dispose()
Write-Host "Done."
