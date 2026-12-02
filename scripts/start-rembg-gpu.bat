@echo off
setlocal
cd /d "%~dp0\.."
set REMBG_DEVICE=gpu
echo [rembg] GPU mode ^| http://127.0.0.1:7001
echo [rembg] Prefer CUDA (onnxruntime-gpu). Fallback: DirectML.

python -c "import onnxruntime as o; o.preload_dlls(directory='') if hasattr(o,'preload_dlls') else None; p=o.get_available_providers(); assert 'CUDAExecutionProvider' in p or 'DmlExecutionProvider' in p" 1>nul 2>nul
if errorlevel 1 (
  echo [rembg] installing onnxruntime-gpu 1.26 + CUDA12/cuDNN via pip ...
  python -m pip uninstall -y onnxruntime onnxruntime-gpu onnxruntime-directml 1>nul 2>nul
  python -m pip install "onnxruntime-gpu[cuda,cudnn]==1.26.0" pillow numpy scipy rembg -i https://mirrors.aliyun.com/pypi/simple/ --trusted-host mirrors.aliyun.com
  if errorlevel 1 (
    echo [rembg] CUDA pip install failed. Trying DirectML ...
    python -m pip install onnxruntime-directml pillow numpy scipy rembg -i https://mirrors.aliyun.com/pypi/simple/ --trusted-host mirrors.aliyun.com
  )
)

python scripts\rembg-server.py --device gpu --model u2netp
echo.
echo [rembg] exited
pause
endlocal
