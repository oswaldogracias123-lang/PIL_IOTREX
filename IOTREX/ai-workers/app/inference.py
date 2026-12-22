"""Shared helpers for running models safely behind async endpoints."""

from __future__ import annotations

import asyncio
import io
import threading
from collections.abc import Callable
from typing import TypeVar

from PIL import Image, ImageOps, UnidentifiedImageError

# Models are module-level singletons and are not thread safe, so only one request may use them at a time.
MODEL_LOCK = threading.Lock()


T = TypeVar("T")


async def run_model(work: Callable[[], T]) -> T:
    """Run blocking model code in a thread, so /health and other requests keep responding."""

    def _locked() -> T:
        with MODEL_LOCK:
            return work()

    return await asyncio.to_thread(_locked)


class InvalidUploadError(ValueError):
    """The uploaded file is damaged or is not the expected type."""


def open_image(image_bytes: bytes) -> Image.Image:
    """Decode an upload completely, so damaged files fail here and not in the middle of an analysis."""
    try:
        img = Image.open(io.BytesIO(image_bytes))
        img.load()
        return img
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError, ValueError) as exc:
        raise InvalidUploadError("This file is not a readable image. Upload a JPG, PNG or WebP photo.") from exc


def open_upright_rgb(image_bytes: bytes) -> Image.Image:
    """Decode and rotate a phone photo the way browsers display it, so drawn boxes line up."""
    return ImageOps.exif_transpose(open_image(image_bytes)).convert("RGB")
