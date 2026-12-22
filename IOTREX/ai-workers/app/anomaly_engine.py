"""Phases 10–11 — Geographical Anomaly Engine, 5-State Classification & Alert Deduplication."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any


def classify_area_state(
    ndvi_current: float | None,
    ndvi_baseline: float | None,
    valid_coverage_pct: float,
) -> dict[str, Any]:
    """Classify a farm section into one of the 5 non-negotiable IOTREX states:
    GREEN (Healthy-looking), YELLOW (Monitor), ORANGE (Inspection needed),
    RED (Priority inspection), GREY (Insufficient data).
    """
    if ndvi_current is None or valid_coverage_pct < 30.0:
        return {
            "area_state": "GREY",
            "label": "Insufficient data",
            "anomaly_score": None,
            "uncertainty_code": "INSUFFICIENT_OBSERVATION_COVERAGE",
            "recommended_action": "Await clear satellite pass or upload georeferenced drone/field imagery.",
        }

    baseline = ndvi_baseline if ndvi_baseline is not None else 0.65
    delta = round(ndvi_current - baseline, 4)
    drop = max(0.0, baseline - ndvi_current)
    anomaly_score = round(min(1.0, drop / 0.45), 3)

    if ndvi_current < 0.25 or drop >= 0.22:
        state, label = "RED", "Priority inspection"
        action = "Physically inspect this section within 24 hours; check water stress, pests, and root zone."
    elif ndvi_current < 0.40 or drop >= 0.14:
        state, label = "ORANGE", "Inspection needed"
        action = "Schedule field scouting and capture close-up leaf/soil photos for Crop Doctor."
    elif ndvi_current < 0.55 or drop >= 0.07:
        state, label = "YELLOW", "Monitor"
        action = "Monitor next observation cycle and verify irrigation uniformity."
    else:
        state, label = "GREEN", "Healthy-looking"
        action = "No immediate physical anomaly detected; continue routine monitoring."

    return {
        "area_state": state,
        "label": label,
        "ndvi_current": ndvi_current,
        "ndvi_baseline": baseline,
        "ndvi_delta": delta,
        "anomaly_score": anomaly_score,
        "valid_coverage_pct": valid_coverage_pct,
        "uncertainty_code": None,
        "recommended_action": action,
    }


def deduplicate_alerts(
    existing_alerts: list[dict[str, Any]],
    candidate: dict[str, Any],
    cooldown_hours: int = 24,
) -> dict[str, Any]:
    """Prevent duplicate alerts for the same section + alert_type within cooldown_hours."""
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(hours=cooldown_hours)

    for alert in existing_alerts:
        if (
            alert.get("section_id") == candidate.get("section_id")
            and alert.get("alert_type") == candidate.get("alert_type")
            and alert.get("status") != "resolved"
        ):
            created_str = alert.get("created_at")
            if created_str:
                try:
                    created = datetime.fromisoformat(created_str.replace("Z", "+00:00"))
                    if created.tzinfo is None:
                        created = created.replace(tzinfo=timezone.utc)
                    if created >= cutoff:
                        return {
                            "should_emit": False,
                            "deduplicated_against_id": alert.get("id"),
                            "reason": f"Active alert already emitted within {cooldown_hours}h window.",
                        }
                except ValueError:
                    pass

    return {"should_emit": True, "deduplicated_against_id": None, "reason": "New anomaly alert."}


def get_model_registry() -> list[dict[str, Any]]:
    """Honest registry of AI/geospatial models and their current operational status."""
    return [
        {
            "model_key": "sentinel2_ndvi_ndre_v1",
            "domain": "satellite",
            "status": "REAL",
            "description": "Deterministic Sentinel-2 L2A SCL cloud mask + NDVI/NDRE computation via CDSE STAC v1.",
        },
        {
            "model_key": "soil_pdf_lab_parser_v1",
            "domain": "soil",
            "status": "REAL",
            "description": "Unit-preserving PDF soil lab parser with mandatory farmer verification gate.",
        },
        {
            "model_key": "drone_quality_gate_v1",
            "domain": "drone",
            "status": "REAL",
            "description": "Resolution, Laplacian sharpness, exposure, and EXIF GPS georeferencing validator.",
        },
        {
            "model_key": "unet_canopy_segmentation_v1",
            "domain": "computer_vision",
            "status": "UNAVAILABLE",
            "description": "U-Net canopy stress segmentation — requires trained ONNX weights (UNET_WEIGHTS_PATH).",
        },
    ]
