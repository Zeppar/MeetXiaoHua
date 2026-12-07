@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0\.."
set REMBG_DEVICE=gpu
REM 猫脸特征（DINOv2 Small）；没有该文件则 /api/embed 自动关闭
if exist "%~dp0\..\models\dinov2-small.onnx" (
  set "CAT_REID_MODEL=%~dp0\..\models\dinov2-small.onnx"
  echo [rembg] CAT_REID_MODEL=models\dinov2-small.onnx
) else (
  echo [rembg] no models\dinov2-small.onnx — embed disabled
)
echo [rembg] GPU mode ^| http://127.0.0.1:7001
echo [rembg] Prefer CUDA (onnxruntime-gpu). Fallback: DirectML.

REM 把 pip 安装的 nvidia/*/bin 加入 PATH（否则 cuDNN 子库加载失败会回退 CPU）
for /d %%D in ("%LocalAppData%\Programs\Python\Python313\Lib\site-packages\nvidia\*") do (
  if exist "%%~fD\bin" set "PATH=%%~fD\bin;!PATH!"
)
for /f "delims=" %%P in ('python -c "import site; print(site.getsitepackages()[0])" 2^>nul') do (
  for /d %%D in ("%%P\nvidia\*") do (
    if exist "%%~fD\bin" set "PATH=%%~fD\bin;!PATH!"
  )
)

python -c "import onnxruntime as o; o.preload_dlls(directory='') if hasattr(o,'preload_dlls') else None; p=o.get_available_providers(); assert 'CUDAExecutionProvider' in p or 'DmlExecutionProvider' in p" 1>nul 2>nul
if errorlevel 1 (
  echo [rembg] CUDA EP missing. Install local wheels under %%TEMP%%\mxh-cuda-wheels or:
  echo   pip install "onnxruntime-gpu[cuda,cudnn]==1.26.0"
  echo Trying DirectML fallback ...
  python -m pip uninstall -y onnxruntime onnxruntime-gpu 1>nul 2>nul
  python -m pip install onnxruntime-directml pillow numpy scipy rembg -i https://mirrors.aliyun.com/pypi/simple/ --trusted-host mirrors.aliyun.com
)

python scripts\rembg-server.py --device gpu --model birefnet-general-lite
echo.
echo [rembg] exited
pause
endlocal
