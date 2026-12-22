"""Serverless 24/7 GPU deployment for IOTREX SAM 2 AI Workers on Modal.

Deploy once from your Mac:
    pip install modal
    modal setup
    cd IOTREX/ai-workers
    modal deploy modal_app.py

Modal gives you a permanent HTTPS URL (e.g. https://<workspace>--iofarms-ai-workers-api.modal.run)
that runs on NVIDIA T4/L4 GPU for ANY phone, tablet, laptop, or PC — even when your Mac is OFF!
Scales to zero automatically when nobody is using it.
"""

from __future__ import annotations

import modal

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("libgl1", "libglib2.0-0")
    .pip_install_from_requirements("requirements.txt")
    .add_local_dir("app", remote_path="/root/app")
    .add_local_dir("weights", remote_path="/root/weights")
)

# Kept from before the rename: a new app name would deploy to a new URL.
app = modal.App("iofarms-ai-workers", image=image)


@app.function(
    gpu="T4",
    scaledown_window=120,
    timeout=120,
)
@modal.asgi_app()
def api():
    from app.main import app as fastapi_app

    return fastapi_app
