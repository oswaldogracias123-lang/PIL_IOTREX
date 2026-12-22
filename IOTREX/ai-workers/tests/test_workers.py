"""Pytest suite for IOTREX Python AI & Geospatial Workers (Phases 7–11)."""

from __future__ import annotations

import io
from datetime import datetime, timezone

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

from app.anomaly_engine import classify_area_state, deduplicate_alerts
from app.drone_cv import assess_drone_image_quality
from app.main import app
from app.sentinel_stac import compute_ndre, compute_ndvi
from app.soil_ocr import parse_soil_text

client = TestClient(app)


def test_health_and_model_registry() -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["service"] == "iotrex-ai-workers"
    assert any(m["model_key"] == "unet_canopy_segmentation_v1" and m["status"] == "UNAVAILABLE" for m in body["models"])


def test_soil_parser_preserves_original_units_and_requires_verification() -> None:
    sample_lab_text = (
        "Soil Health Card Report\n"
        "pH: 6.8\n"
        "EC: 0.42 dS/m\n"
        "Organic Carbon: 0.65 %\n"
        "Available Nitrogen: 245 kg/ha\n"
        "Available Phosphorus: 18.5 kg/ha\n"
        "Available Potassium: 310 kg/ha\n"
        "Zinc: 0.85 ppm\n"
    )
    res = parse_soil_text(sample_lab_text)
    assert res["verification_required"] is True
    assert res["extracted_count"] == 7
    by_key = {p["parameter_key"]: p for p in res["parameters"]}
    assert by_key["ph"]["value"] == 6.8
    assert by_key["ec"]["original_unit"] == "dS/m"
    assert by_key["nitrogen"]["original_unit"] == "kg/ha"
    assert by_key["zinc"]["original_unit"] == "ppm"
    assert all(p["farmer_verified"] is False for p in res["parameters"])


def test_sentinel_ndvi_ndre_and_scl_cloud_masking() -> None:
    nir = np.array([[0.8, 0.8], [0.7, 0.9]], dtype=np.float64)
    red = np.array([[0.2, 0.2], [0.1, 0.9]], dtype=np.float64)
    re = np.array([[0.4, 0.4], [0.3, 0.8]], dtype=np.float64)
    # Mark pixel (1,1) as SCL=9 (high-probability cloud) -> must be masked out
    scl = np.array([[4, 4], [4, 9]], dtype=np.int32)

    ndvi = compute_ndvi(nir, red, scl)
    assert ndvi["valid_coverage_pct"] == 75.0
    assert ndvi["mean_ndvi"] is not None and ndvi["mean_ndvi"] > 0.6
    assert ndvi["uncertainty_code"] is None

    ndre = compute_ndre(nir, re, scl)
    assert ndre["mean_ndre"] is not None and ndre["mean_ndre"] > 0.3

    # 100% cloudy -> must return GREY + CLOUD_OCCLUSION
    all_clouds = np.full((2, 2), 9, dtype=np.int32)
    cloudy = compute_ndvi(nir, red, all_clouds)
    assert cloudy["area_state"] == "GREY"
    assert cloudy["mean_ndvi"] is None
    assert cloudy["uncertainty_code"] == "CLOUD_OCCLUSION"


def test_drone_quality_gate_rejects_low_res_and_blurry_images() -> None:
    # Small uniform grey image -> low resolution + blurry
    img = Image.new("RGB", (320, 240), color=(128, 128, 128))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    res = assess_drone_image_quality(buf.getvalue())
    assert res["quality_passed"] is False
    assert any("LOW_RESOLUTION" in i for i in res["issues"])
    assert any("BLURRY_IMAGE" in i for i in res["issues"])
    assert res["segmentation_model"]["status"] == "UNAVAILABLE"


def test_five_state_anomaly_classification_and_deduplication() -> None:
    assert classify_area_state(0.72, 0.70, 95.0)["area_state"] == "GREEN"
    assert classify_area_state(0.50, 0.65, 90.0)["area_state"] == "ORANGE"
    assert classify_area_state(0.20, 0.65, 90.0)["area_state"] == "RED"
    assert classify_area_state(0.70, 0.70, 15.0)["area_state"] == "GREY"

    now_iso = datetime.now(timezone.utc).isoformat()
    dedupe = deduplicate_alerts(
        existing_alerts=[
            {
                "id": "alert-1",
                "section_id": "sec-a",
                "alert_type": "ndvi_drop",
                "status": "open",
                "created_at": now_iso,
            }
        ],
        candidate={"section_id": "sec-a", "alert_type": "ndvi_drop"},
        cooldown_hours=24,
    )
    assert dedupe["should_emit"] is False
    assert dedupe["deduplicated_against_id"] == "alert-1"
