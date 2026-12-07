@echo off
setlocal
cd /d "%~dp0\.."
set REMBG_DEVICE=cpu
if exist "%~dp0\..\models\dinov2-small.onnx" (
  set "CAT_REID_MODEL=%~dp0\..\models\dinov2-small.onnx"
  echo [rembg] CAT_REID_MODEL=models\dinov2-small.onnx
) else (
  echo [rembg] no models\dinov2-small.onnx — embed disabled
)
echo [rembg] CPU mode ^| http://127.0.0.1:7001
python -c "import onnxruntime" 1>nul 2>nul
if errorlevel 1 (
  echo [rembg] installing onnxruntime ...
  python -m pip install --upgrade pip
  python -m pip install "onnxruntime" "rembg[cpu]" pillow numpy scipy
  if errorlevel 1 (
    echo [rembg] install failed, check network then retry
    pause
    exit /b 1
  )
)
python scripts\rembg-server.py --device cpu --model birefnet-general-lite
echo.
echo [rembg] exited
pause
endlocal
