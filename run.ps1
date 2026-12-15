# AutoCaption launcher (Windows). Creates .venv on first run, starts the app, opens the browser.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path .venv/Scripts/python.exe)) {
    $py = Get-Command py -ErrorAction SilentlyContinue
    if ($py) { py -3.12 -m venv .venv; if (-not (Test-Path .venv/Scripts/python.exe)) { py -m venv .venv } }
    else { python -m venv .venv }
    .venv/Scripts/python.exe -m pip install -r requirements.txt
}
# NVIDIA GPU present? Install the CUDA libraries faster-whisper needs to use it.
# Without them transcription silently falls back to CPU and takes minutes.
# One-time download, only on machines with an NVIDIA card.
if ((Get-Command nvidia-smi -ErrorAction SilentlyContinue) -and
    -not (Test-Path .venv/Lib/site-packages/nvidia/cublas/bin)) {
    Write-Host "NVIDIA GPU found - installing CUDA libraries for fast transcription (one time)..."
    .venv/Scripts/python.exe -m pip install nvidia-cublas-cu12 nvidia-cudnn-cu12
}
if (-not $env:AUTOCAPTION_PORT) {
    $port = 8780
    $busy = Get-NetTCPConnection -LocalPort 8780 -State Listen -ErrorAction SilentlyContinue
    if ($busy) { $port = 8781 }
    $env:AUTOCAPTION_PORT = "$port"
}
Start-Process "http://127.0.0.1:$env:AUTOCAPTION_PORT"
.venv/Scripts/python.exe app.py
