"""The Modal GPU image must hold CUDA 12 cuBLAS, which faster-whisper opens by name.

The slim image has no CUDA toolkit. Current PyTorch wheels ship CUDA 13's
libcublas.so.13 under nvidia/cu13/lib, which does not satisfy CTranslate2's
dlopen of libcublas.so.12. The worker already opens libraries from
nvidia/cublas/lib; the image has to put the CUDA 12 build there and fail at
build time if that library cannot be loaded.
"""

from backend.services.process_watchdog import PROJECT_ROOT
from backend.workers import transcribe_worker as worker

MODAL_APP = (PROJECT_ROOT / "gpu" / "modal_app.py").read_text(encoding="utf-8")


def test_the_cloud_image_installs_cuda_12_cublas():
    """PyTorch's CUDA 13 wheels do not provide libcublas.so.12."""
    assert "nvidia-cublas-cu12" in MODAL_APP


def test_the_cloud_image_fails_to_build_when_cublas_12_cannot_be_loaded():
    """A missing library used to show up only as a lost transcript on the GPU."""
    image = MODAL_APP[MODAL_APP.index("image =") : MODAL_APP.index("render_image =")]
    assert "nvidia-cublas-cu12" in image
    assert "_CUBLAS_CHECK" in image
    assert "libcublas.so.12" in MODAL_APP
    assert "libcublasLt.so.12" in MODAL_APP
    assert "CDLL" in MODAL_APP


def test_the_worker_opens_cuda_libraries_from_the_cuda_12_wheel_layout():
    """nvidia-cublas-cu12 installs under nvidia/cublas/lib; CUDA 13 uses nvidia/cu13/lib."""
    assert worker.CUDA_LIBRARIES == ("cublas", "cudnn")
