@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0\.."
set REMBG_DEVICE=gpu
REM 猫脸特征（DINOv2 Small）；没有该文件则 /api/embed 自动关闭
if exist "%~dp0\..\models\dinov2-small.onnx" (
  set "CAT_REID_MODEL=%~dp0\..\models\dinov2-small.onnx"
  echo [rembg] CAT_REID_MODEL=models\dinov2-small.onnx
) else (
  echo [rembg] no models\dinov2-small.onnx - embed disabled
)
echo [rembg] GPU mode ^| http://127.0.0.1:7001
echo [rembg] Prefer CUDA (onnxruntime-gpu), then DirectML, else CPU.

REM 把 pip 安装的 nvidia/*/bin 加入 PATH（否则 cuDNN 子库加载失败会回退 CPU）
REM 系统 site-packages 和用户 site-packages 都找，不写死 Python 版本
for /f "delims=" %%P in ('python -c "import site; print('\n'.join(site.getsitepackages() + [site.getusersitepackages()]))" 2^>nul') do (
  for /d %%D in ("%%P\nvidia\*") do (
    if exist "%%~fD\bin" set "PATH=%%~fD\bin;!PATH!"
  )
)

REM 一个包都没装时才安装；已装的 onnxruntime / onnxruntime-gpu / onnxruntime-directml 一律不卸载
REM （onnxruntime-gpu 自带 CPU 推理，CPU、GPU 两个启动脚本可以共用）
python -c "import onnxruntime" 1>nul 2>nul
if errorlevel 1 (
  echo [rembg] onnxruntime not found, installing onnxruntime-gpu ...
  python -m pip install "onnxruntime-gpu[cuda,cudnn]==1.26.0" pillow numpy scipy rembg -i https://mirrors.aliyun.com/pypi/simple/ --trusted-host mirrors.aliyun.com
  if errorlevel 1 (
    echo [rembg] install failed, check network then retry
    pause
    exit /b 1
  )
)

python -c "import onnxruntime as o; o.preload_dlls(directory='') if hasattr(o,'preload_dlls') else None; p=o.get_available_providers(); assert 'CUDAExecutionProvider' in p or 'DmlExecutionProvider' in p" 1>nul 2>nul
if errorlevel 1 (
  echo [rembg] WARNING: no CUDA / DirectML found, this run will use CPU.
  echo [rembg] Nothing is uninstalled. To enable CUDA, run manually:
  echo   python -m pip install "onnxruntime-gpu[cuda,cudnn]==1.26.0"
)

REM 先加载 u2netp 粗抠，服务启动后后台预热 BiRefNet 精修
python scripts\rembg-server.py --device gpu --model u2netp
echo.
echo [rembg] exited
pause
endlocal
