"""Regression tests for bugs that reached farmers."""

from __future__ import annotations

import io
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.anomaly_engine import deduplicate_alerts
from app import crop_doctor_cv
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


def _classifier_says(monkeypatch: pytest.MonkeyPatch, confidence: float) -> None:
    """Stands in for the real model, which would have to be downloaded."""
    best = {"raw_label": "Healthy Blueberry Plant", "plant": "Blueberry", "condition": "Healthy", "is_healthy": True, "confidence": confidence}
    monkeypatch.setattr(crop_doctor_cv, "_get_yolo_model", lambda stem: None)
    monkeypatch.setattr(
        crop_doctor_cv,
        "_classify_plant_ai",
        lambda img, preferred_plant=None: {
            "detected_plant": "Blueberry", "detected_condition": "Healthy", "is_healthy": True,
            "confidence": confidence, "top_predictions": [best], "all_predictions": [("Healthy Blueberry Plant", confidence)],
        },
    )


def _photo(color: tuple[int, int, int]) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (320, 240), color).save(buffer, "PNG")
    return buffer.getvalue()


def test_photo_without_a_plant_gets_no_plant_name_or_health_verdict(monkeypatch: pytest.MonkeyPatch) -> None:
    _classifier_says(monkeypatch, 0.10)
    result = crop_doctor_cv.analyze_plant_image(_photo((70, 110, 190)))
    assert result["plant_detected"] is False
    assert result["is_healthy"] is False
    assert (result["crop_name"], result["top_predictions"], result["possibilities"]) == ("", [], [])


def test_green_and_dried_brown_leaves_still_get_a_result(monkeypatch: pytest.MonkeyPatch) -> None:
    _classifier_says(monkeypatch, 0.10)
    green = crop_doctor_cv.analyze_plant_image(_photo((50, 130, 45)))
    assert (green["plant_detected"], green["certain"], green["crop_name"]) == (True, False, "Not sure")
    _classifier_says(monkeypatch, 0.42)
    brown = crop_doctor_cv.analyze_plant_image(_photo((120, 72, 45)))
    assert (brown["foliage_detected"], brown["plant_detected"]) == (False, True)
    assert set(brown) == set(crop_doctor_cv._no_plant_result(1, 1, True, 1.0))


def _boxes(*labels: tuple[str, float]) -> list[dict]:
    return [{"label": label, "confidence": conf} for label, conf in labels]


def _guess(**probabilities: float) -> dict:
    predictions = [(name.replace("_", " "), p) for name, p in probabilities.items()]
    label, confidence = max(predictions, key=lambda x: x[1])
    plant, condition, healthy = _parse_plant_and_condition(label)
    return {"detected_plant": plant, "detected_condition": condition, "is_healthy": healthy,
            "confidence": confidence, "all_predictions": predictions}


def test_healthy_tomato_is_not_called_squash_with_mildew() -> None:
    guess = _guess(Squash_with_Powdery_Mildew=0.46, Tomato_with_Late_Blight=0.22)
    verdict = crop_doctor_cv._judge(_boxes(("Tomato leaf", 0.94), ("Tomato leaf", 0.92)), guess)
    assert verdict == ("Tomato", "Healthy", True, 0.94)
    # The same guess without the leaf detector must not become a diagnosis.
    assert crop_doctor_cv._judge([], guess) is None


def test_all_leaves_are_drawn_as_one_box() -> None:
    leaves = [{"box": [0.1, 0.2, 0.4, 0.5]}, {"box": [0.3, 0.1, 0.9, 0.6]}]
    boxes = crop_doctor_cv._single_box(leaves, None, "Tomato · Healthy", "#10b981", 0.94)
    assert [b["box"] for b in boxes] == [[0.1, 0.1, 0.9, 0.6]]


def test_pest_wins_over_a_wrong_leaf_disease(monkeypatch: pytest.MonkeyPatch) -> None:
    """A real mealybug photo is 'Potato leaf late blight' for the leaf model."""
    _classifier_says(monkeypatch, 0.39)
    found = {
        "plant": [{"label": "Potato leaf late blight", "confidence": 0.81, "box": [0.0, 0.0, 1.0, 1.0]}],
        "best": [{"label": "Nipaecoccus vastalor", "confidence": 0.83, "box": [0.3, 0.3, 0.5, 0.6]},
                 {"label": "Nipaecoccus vastalor", "confidence": 0.73, "box": [0.4, 0.5, 0.7, 0.8]}],
    }
    monkeypatch.setattr(crop_doctor_cv, "_run_yolo_detector", lambda stem, *a, **k: [dict(b) for b in found[stem]])
    result = crop_doctor_cv.analyze_plant_image(_photo((50, 130, 45)))
    assert (result["crop_name"], result["detected_condition"]) == ("Unknown plant", "Possible pest: Mealybug")
    assert [(d["label"], d["box"]) for d in result["detections"]] == [("Mealybug", [0.3, 0.3, 0.7, 0.8])]
    assert (result["is_healthy"], result["pests_detected"]) == (False, ["Mealybug"])


def test_disease_needs_both_models_or_a_sure_detector() -> None:
    corn = _boxes(("Corn leaf blight", 0.76))
    assert crop_doctor_cv._judge(corn, _guess(Healthy_Tomato_Plant=0.31)) is None
    agreed = _guess(**{"Corn_(Maize)_with_Northern_Leaf_Blight": 0.7})
    assert crop_doctor_cv._judge(corn, agreed) == ("Corn", "Blight", False, 0.76)
    assert crop_doctor_cv._judge(_boxes(("Tomato leaf", 0.9)), _guess(Tomato_with_Late_Blight=0.9)) is None
    # Measured on a cropped photo of a healthy plant.
    assert crop_doctor_cv._judge(_boxes(("Tomato leaf", 0.97)), _guess(Tomato_with_Late_Blight=0.68)) == ("Tomato", "Healthy", True, 0.97)
    # The classifier knows only lab photos, so a sure detector does not wait for it.
    unknown = _guess(Healthy_Grape_Plant=0.5)
    assert crop_doctor_cv._judge(_boxes(("Tomato leaf late blight", 0.8)), unknown) == ("Tomato", "Late Blight", False, 0.8)
    assert crop_doctor_cv._judge(_boxes(("Tomato leaf late blight", 0.7)), unknown) is None
    assert crop_doctor_cv._judge(_boxes(("Corn leaf blight", 0.8)), unknown) is None


def test_unsure_result_shows_the_best_guess_as_a_possibility() -> None:
    assert crop_doctor_cv._best_guess(_boxes(("Tomato leaf late blight", 0.6))) == ("Tomato", "Possible Late Blight", 0.6)
    assert crop_doctor_cv._best_guess(_boxes(("Tomato leaf", 0.6))) == ("Tomato", "Not sure", 0.6)
    assert crop_doctor_cv._best_guess(_boxes(("Tomato leaf late blight", 0.46))) is None


@pytest.mark.parametrize(
    ("label", "expected"),
    [
        ("Tomato leaf late blight", ("Tomato", "Late Blight", False)),
        ("Bell pepper leaf spot", ("Bell Pepper", "Spot", False)),
        ("Soyabean leaf", ("Soybean", "Healthy", True)),
        ("grape leaf black rot", ("Grape", "Black Rot", False)),
    ],
)
def test_detector_labels(label: str, expected: tuple[str, str, bool]) -> None:
    assert crop_doctor_cv._parse_detector_label(label) == expected


def test_click_selects_the_field_under_it_and_never_a_distant_one() -> None:
    def square(lng: float, size: float) -> dict[str, object]:
        return {"points": [[lng, 20.0], [lng + size, 20.0], [lng + size, 20.0 + size], [lng, 20.0 + size]]}

    large, small = square(73.800, 0.003), square(73.8031, 0.0004)
    # Inside the large field but closer to the centre of the small one.
    assert _field_at_click([large, small], 73.8029, 20.0002) is large
    assert _field_at_click([large, small], 73.8100, 20.0002) is None
