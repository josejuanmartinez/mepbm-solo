# Renders src/ui/voiceQuotes.json, fully offline: lines -> public/voices/<bank>-<i>.mp3, quotes -> public/voices/q/<slug>.mp3.
# Windows speech (System.Speech) -> WAV -> ffmpeg (pitch/tempo/echo per voice) -> MP3.
# Usage: powershell -File scripts/gen-voice-quotes.ps1 [-Force]
param([switch]$Force)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech

$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root 'public\voices\q'
New-Item -ItemType Directory -Force $out | Out-Null
$ffmpeg = (Get-Command ffmpeg).Source
$json = Get-Content (Join-Path $root 'src\ui\voiceQuotes.json') -Raw -Encoding UTF8 | ConvertFrom-Json

# voice bank -> Windows voice, speaking rate, pitch factor (<1 deeper), tempo fix, extra ffmpeg filter
$styles = @{
  human      = @('Microsoft David Desktop', -1, 0.95, 1.0,  '')
  lady       = @('Microsoft Zira Desktop',  -1, 1.0,  1.0,  '')
  dunedain   = @('Microsoft David Desktop', -2, 0.88, 1.05, '')
  dwarf      = @('Microsoft David Desktop', -1, 0.78, 1.15, '')
  elf        = @('Microsoft David Desktop', -3, 1.06, 0.98, 'aecho=0.8:0.6:40:0.2')
  elfmaid    = @('Microsoft Zira Desktop',  -3, 1.04, 0.98, 'aecho=0.8:0.6:40:0.2')
  elflord    = @('Microsoft David Desktop', -4, 0.92, 1.0,  'aecho=0.8:0.6:50:0.25')
  beorning   = @('Microsoft David Desktop', -2, 0.8,  1.12, '')
  wildman    = @('Microsoft David Desktop',  0, 0.9,  1.05, '')
  easterling = @('Microsoft David Desktop', -2, 0.84, 1.08, '')
  southron   = @('Microsoft David Desktop', -1, 0.9,  1.05, '')
  orc        = @('Microsoft David Desktop',  0, 0.7,  1.25, 'acrusher=bits=10:mix=0.25')
  nazgul     = @('Microsoft David Desktop', -3, 0.68, 1.15, 'aecho=0.8:0.7:60|120:0.35|0.25')
  saruman    = @('Microsoft David Desktop', -3, 0.9,  1.0,  'aecho=0.8:0.6:45:0.2')
}

function Get-Slug([string]$name) { ($name.ToLowerInvariant() -replace '[^a-z0-9]+', '-').Trim('-') }

$wav = Join-Path $env:TEMP 'mepbm-voice.wav'
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$speed = 1.5   # overall speech speed (pitch unchanged)
$made = 0
function Render-Line([string]$text, [string]$voice, [string]$file) {
  if ((Test-Path $file) -and -not $Force) { return }
  $st = $styles[$voice]
  if (-not $st) { throw "Unknown voice '$voice' for '$text'" }
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $s.SelectVoice($st[0]); $s.Rate = $st[1]
  $s.SetOutputToWaveFile($wav, $fmt)
  $s.Speak($text); $s.Dispose()
  $filter = "asetrate=$(22050 * $st[2]),aresample=44100,atempo=$($st[3] * $speed)"
  if ($st[4]) { $filter += ',' + $st[4] }
  & $ffmpeg -y -loglevel error -i $wav -af $filter -ac 1 -c:a libmp3lame -b:a 96k $file
  if ($LASTEXITCODE) { throw "ffmpeg failed for '$text'" }
  $script:made++
}
foreach ($b in $json.lines.PSObject.Properties) {
  $i = 0
  foreach ($text in $b.Value) { Render-Line $text $b.Name (Join-Path $root "public\voices\$($b.Name)-$i.mp3"); $i++ }
}
foreach ($p in $json.quotes.PSObject.Properties) {
  Render-Line $p.Value.text $p.Value.voice (Join-Path $out ((Get-Slug $p.Name) + '.mp3'))
}
Remove-Item $wav -ErrorAction SilentlyContinue
"Rendered $made clip(s) into $out"
