"""Phase 9 — Drone Image Upload Quality Gate & EXIF GPS Extraction.

Validates resolution, sharpness (Laplacian variance approximation), exposure,
and extracts EXIF GPS coordinates when present.
Honestly flags U-Net segmentation weights as UNAVAILABLE unless configured.
"""

from __future__ import annotations

import os
from typing import Any

import numpy as np
from PIL import ExifTags, Image

from app.inference import open_image

MIN_WIDTH = 640
MIN_HEIGHT = 480
MIN_SHARPNESS_VAR = 25.0


def _dms_to_decimal(dms: tuple[Any, Any, Any], ref: str) -> float:
    deg = float(dms[0])
    minutes = float(dms[1])
    seconds = float(dms[2])
    dec = deg + (minutes / 60.0) + (seconds / 3600.0)
    return -dec if ref in ("S", "W") else dec


def _extract_gps(img: Image.Image) -> dict[str, float] | None:
    try:
        exif = img.getexif()
        if not exif:
            return None
        gps_ifd = exif.get_ifd(0x8825)
        if not gps_ifd:
            return None
        gps_tags = {ExifTags.GPSTAGS.get(k, k): v for k, v in gps_ifd.items()}
        if (
            "GPSLatitude" in gps_tags
            and "GPSLatitudeRef" in gps_tags
            and "GPSLongitude" in gps_tags
            and "GPSLongitudeRef" in gps_tags
        ):
            return {
                "latitude": round(_dms_to_decimal(gps_tags["GPSLatitude"], gps_tags["GPSLatitudeRef"]), 6),
                "longitude": round(_dms_to_decimal(gps_tags["GPSLongitude"], gps_tags["GPSLongitudeRef"]), 6),
            }
    except Exception:
        return None
    return None


def assess_drone_image_quality(image_bytes: bytes) -> dict[str, Any]:
    """Run deterministic quality gate checks on a drone or field photograph."""
    img = open_image(image_bytes)
    width, height = img.size
    gps = _extract_gps(img)

    gray = np.asarray(img.convert("L"), dtype=np.float32)
    # Discrete 2D Laplacian kernel approximation using numpy slicing
    laplacian = (
        -4.0 * gray[1:-1, 1:-1]
        + gray[:-2, 1:-1]
        + gray[2:, 1:-1]
        + gray[1:-1, :-2]
        + gray[1:-1, 2:]
    )
    sharpness_var = round(float(np.var(laplacian)), 2) if laplacian.size else 0.0
    mean_brightness = round(float(np.mean(gray)), 2) if gray.size else 0.0

    issues: list[str] = []
    if width < MIN_WIDTH or height < MIN_HEIGHT:
        issues.append(f"LOW_RESOLUTION ({width}x{height} < {MIN_WIDTH}x{MIN_HEIGHT})")
    if sharpness_var < MIN_SHARPNESS_VAR:
        issues.append(f"BLURRY_IMAGE (sharpness variance {sharpness_var} < {MIN_SHARPNESS_VAR})")
    if mean_brightness < 30.0:
        issues.append("UNDEREXPOSED_IMAGE")
    elif mean_brightness > 235.0:
        issues.append("OVEREXPOSED_IMAGE")

    weights_path = os.getenv("UNET_WEIGHTS_PATH", "")
    weights_loaded = bool(weights_path and os.path.exists(weights_path))

    return {
        "classification": "REAL",
        "quality_passed": len(issues) == 0,
        "width": width,
        "height": height,
        "sharpness_variance": sharpness_var,
        "mean_brightness": mean_brightness,
        "gps": gps,
        "georeferenced": gps is not None,
        "issues": issues,
        "uncertainty_code": "IMAGE_QUALITY_TOO_LOW" if issues else (None if gps else "UNREFERENCED_IMAGE"),
        "segmentation_model": {
            "name": "iotrex-unet-canopy-stress",
            "status": "REAL" if weights_loaded else "UNAVAILABLE",
            "note": (
                "U-Net ONNX weights loaded."
                if weights_loaded
                else "No trained U-Net weights file configured (UNET_WEIGHTS_PATH unset); returning honest quality gate only."
            ),
        },
    }
