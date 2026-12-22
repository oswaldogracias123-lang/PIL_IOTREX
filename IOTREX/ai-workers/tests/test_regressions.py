"""Regression tests for bugs that reached farmers."""

from __future__ import annotations

import io
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.anomaly_engine import deduplicate_alerts
from app.crop_doctor_cv import _extract_plant_from_yolo_label, _parse_plant_and_condition
from app.ftw_rgb_boundary import _field_at_click
from app.inference import open_upright_rgb
from app.main import MAX_UPLOAD_BYTES, app
from app.soil_ocr import parse_soil_text

client = TestClient(app)


@pytest.mark.parametrize(
    ("text", "key", "value", "unit"),
    [
        ("pH (1:2.5): 6.8", "ph", 6.8, "pH"),
        ("pH 1:2.5 7.1", "ph", 7.1, "pH"),
        ("Available Phosphorus (P2O5): 18.5 kg/ha", "phosphorus", 18.5, "kg/ha"),
        ("Available Nitrogen (ppm) 120", "nitrogen", 120.0, "ppm"),
        ("Available Sulphur: 14 ppm", "sulphur", 14.0, "ppm"),
        ("Sulfur 9.5 mg/kg", "sulphur", 9.5, "mg/kg"),
        ("Available Potassium (K2O) : 310", "potassium", 310.0, "kg/ha"),
        ("EC (dS/m): 0.42", "ec", 0.42, "dS/m"),
    ],
)
def test_soil_values_are_not_read_from_labels(text: str, key: str, value: float, unit: str) -> None:
    params = {p["parameter_key"]: p for p in parse_soil_text(text)["parameters"]}
    assert params[key]["value"] == value
    assert params[key]["original_unit"] == unit


def test_damaged_uploads_get_a_client_error() -> None:
    for path in ("/crop-doctor/analyze-image", "/drone/quality-gate"):
        assert client.post(path, files={"file": ("x.jpg", b"not an image", "image/jpeg")}).status_code == 422
    assert client.post("/soil/extract", files={"file": ("x.pdf", b"not a pdf", "application/pdf")}).status_code == 422
    too_big = b"0" * (MAX_UPLOAD_BYTES + 1)
    assert client.post("/drone/quality-gate", files={"file": ("x.jpg", too_big, "image/jpeg")}).status_code == 413


def test_sentinel_search_rejects_invalid_dates() -> None:
    body = {"geometry": {}, "start_date": "2026-02-30", "end_date": "2026-03-01"}
    assert client.post("/sentinel/search", json=body).status_code == 422


def test_phone_photos_are_rotated_like_the_browser_shows_them() -> None:
    img = Image.new("RGB", (40, 20))
    exif = Image.Exif()
    exif[0x0112] = 6
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif)
    assert open_upright_rgb(buf.getvalue()).size == (20, 40)


def test_alert_times_without_timezone_are_treated_as_utc() -> None:
    recent = (datetime.now(timezone.utc) - timedelta(hours=1)).replace(tzinfo=None).isoformat()
    alert = {"id": "a1", "section_id": "s", "alert_type": "t", "status": "open", "created_at": recent}
    assert deduplicate_alerts([alert], {"section_id": "s", "alert_type": "t"})["should_emit"] is False


@pytest.mark.parametrize(
    ("label", "expected"),
    [
        ("Bell Pepper with Bacterial Spot", ("Bell Pepper", "Bacterial Spot", False)),
        ("Corn (Maize) with Common Rust", ("Corn", "Common Rust", False)),
        ("Healthy Tomato Plant", ("Tomato", "Healthy", True)),
        ("Cedar Apple Rust", ("Apple", "Cedar Apple Rust", False)),
    ],
)
def test_plant_labels(label: str, expected: tuple[str, str, bool]) -> None:
    assert _parse_plant_and_condition(label) == expected


def test_detector_spelling_of_soybean_is_recognised() -> None:
    assert _extract_plant_from_yolo_label("Soyabean leaf") == "Soybean"


def test_click_selects_the_field_under_it_and_never_a_distant_one() -> None:
    def square(lng: float, size: float) -> dict[str, object]:
        return {"points": [[lng, 20.0], [lng + size, 20.0], [lng + size, 20.0 + size], [lng, 20.0 + size]]}

    large, small = square(73.800, 0.003), square(73.8031, 0.0004)
    # Inside the large field but closer to the centre of the small one.
    assert _field_at_click([large, small], 73.8029, 20.0002) is large
    assert _field_at_click([large, small], 73.8100, 20.0002) is None
