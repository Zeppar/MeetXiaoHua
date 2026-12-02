# 等本地 wheel / pip 装好 onnxruntime，再启动 rembg（默认 CPU）
$ErrorActionPreference = 'Continue'
Set-Location (Split-Path $PSScriptRoot -Parent)
$wheel = Join-Path $env:TEMP 'onnxruntime-1.32.0-cp313-cp313-win_amd64.whl'
$expected = 16697937
$device = if ($args[0]) { $args[0] } else { 'cpu' }

function Has-Ort {
  try {
    python -c "import onnxruntime" 2>$null
    return ($LASTEXITCODE -eq 0)
  } catch { return $false }
}

Write-Host "[rembg] checking onnxruntime ..."
if (-not (Has-Ort)) {
  if ((Test-Path $wheel) -and ((Get-Item $wheel).Length -eq $expected)) {
    Write-Host "[rembg] installing from local wheel ..."
    python -m pip install --no-deps $wheel
    python -m pip install "rembg[cpu]" pillow numpy scipy
  } else {
    Write-Host "[rembg] waiting for wheel download or pip install ..."
    $deadline = (Get-Date).AddMinutes(20)
    while (-not (Has-Ort) -and (Get-Date) -lt $deadline) {
      if ((Test-Path $wheel) -and ((Get-Item $wheel).Length -eq $expected)) {
        python -m pip install --no-deps $wheel
        python -m pip install "rembg[cpu]" pillow numpy scipy
        break
      }
      Start-Sleep -Seconds 5
    }
    if (-not (Has-Ort)) {
      Write-Host "[rembg] trying pip install onnxruntime ..."
      python -m pip install onnxruntime "rembg[cpu]" pillow numpy scipy
    }
  }
}

if (-not (Has-Ort)) {
  Write-Host "[rembg] FAILED: onnxruntime still missing. Check network."
  exit 1
}

Write-Host "[rembg] starting device=$device model=u2netp"
python scripts\rembg-server.py --device $device --model u2netp
