"""IOTREX Python FastAPI AI & Geospatial Workers Service."""

from __future__ import annotations

import asyncio
import os
from datetime import date
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.anomaly_engine import classify_area_state, deduplicate_alerts, get_model_registry
from app.crop_doctor_cv import WEIGHTS_DIR, analyze_plant_image
from app.drone_cv import assess_drone_image_quality
from app.ftw_rgb_boundary import (
    detect_all_fields_ftw_rgb,
    detect_single_field_ftw_rgb,
    is_ftw_rgb_available,
)
from app.inference import InvalidUploadError, run_model
from app.sam_boundary import detect_all_fields_in_view, detect_boundary_with_sam2
from app.sentinel_stac import search_sentinel2_stac
from app.soil_ocr import extract_soil_report_from_bytes, parse_soil_text

app = FastAPI(title="IOTREX AI & Geospatial Workers", version="0.2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MODEL_FILES = ("plant.pt", "best.pt", "ftw_india_rgb_effb3.pt", "sam2.1_b.pt")


@app.exception_handler(InvalidUploadError)
async def invalid_upload(_request: Request, exc: InvalidUploadError) -> JSONResponse:
    return JSONResponse(status_code=422, content={"detail": str(exc)})


async def _read_upload(file: UploadFile) -> bytes:
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if not content:
        raise HTTPException(status_code=400, detail="Empty file uploaded.")
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File is larger than 20 MB.")
    return content


class BoundaryDetectRequest(BaseModel):
    lng: float = Field(..., ge=-180.0, le=180.0)
    lat: float = Field(..., ge=-90.0, le=90.0)
    positive_points: list[tuple[float, float]] | None = None
    negative_points: list[tuple[float, float]] | None = None
    force_four_corners: bool = False


class SoilTextRequest(BaseModel):
    raw_text: str = Field(..., min_length=3)


class SentinelSearchRequest(BaseModel):
    geometry: dict[str, Any]
    start_date: date
    end_date: date
    max_cloud_cover: float = Field(default=35.0, ge=0.0, le=100.0)
    limit: int = Field(default=10, ge=1, le=50)


class AreaClassifyRequest(BaseModel):
    ndvi_current: float | None = None
    ndvi_baseline: float | None = None
    valid_coverage_pct: float = Field(default=0.0, ge=0.0, le=100.0)


class AlertDedupeRequest(BaseModel):
    existing_alerts: list[dict[str, Any]] = Field(default_factory=list)
    candidate: dict[str, Any]
    cooldown_hours: int = Field(default=24, ge=1, le=168)


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "service": "iotrex-ai-workers",
        # Without a file its feature still answers, but worse, and nobody would notice.
        "missing_model_files": [name for name in MODEL_FILES if not (WEIGHTS_DIR / name).exists()],
        "status": "ok",
        "models": get_model_registry(),
    }


@app.post("/soil/parse-text")
def soil_parse_text(req: SoilTextRequest) -> dict[str, Any]:
    return parse_soil_text(req.raw_text)


@app.post("/soil/extract")
async def soil_extract(file: UploadFile = File(...)) -> dict[str, Any]:
    content = await _read_upload(file)
    return await asyncio.to_thread(extract_soil_report_from_bytes, content, file.filename or "report.pdf")


@app.post("/sentinel/search")
async def sentinel_search(req: SentinelSearchRequest) -> dict[str, Any]:
    try:
        return await search_sentinel2_stac(
            geometry=req.geometry,
            start_date=req.start_date.isoformat(),
            end_date=req.end_date.isoformat(),
            max_cloud_cover=req.max_cloud_cover,
            limit=req.limit,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"CDSE STAC request failed: {exc}") from exc


@app.post("/drone/quality-gate")
async def drone_quality_gate(file: UploadFile = File(...)) -> dict[str, Any]:
    content = await _read_upload(file)
    return await asyncio.to_thread(assess_drone_image_quality, content)


@app.post("/anomalies/classify")
def anomalies_classify(req: AreaClassifyRequest) -> dict[str, Any]:
    return classify_area_state(
        ndvi_current=req.ndvi_current,
        ndvi_baseline=req.ndvi_baseline,
        valid_coverage_pct=req.valid_coverage_pct,
    )


@app.post("/anomalies/deduplicate-alert")
def anomalies_deduplicate(req: AlertDedupeRequest) -> dict[str, Any]:
    return deduplicate_alerts(
        existing_alerts=req.existing_alerts,
        candidate=req.candidate,
        cooldown_hours=req.cooldown_hours,
    )


@app.post("/boundary/detect")
async def boundary_detect(req: BoundaryDetectRequest) -> dict[str, Any]:
    try:
        engine = os.getenv("BOUNDARY_ENGINE", "ftw_rgb")
        has_multi_prompts = bool(
            (req.positive_points and len(req.positive_points) > 1)
            or (req.negative_points and len(req.negative_points) > 0)
        )
        if engine == "ftw_rgb" and is_ftw_rgb_available() and not has_multi_prompts:
            res = await detect_single_field_ftw_rgb(
                lng=req.lng,
                lat=req.lat,
                force_four_corners=req.force_four_corners,
            )
            if res.get("detected"):
                return res
        return await detect_boundary_with_sam2(
            lng=req.lng,
            lat=req.lat,
            positive_points=req.positive_points,
            negative_points=req.negative_points,
            force_four_corners=req.force_four_corners,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Boundary detection failed: {exc}") from exc


class ScanFieldsRequest(BaseModel):
    lng: float = Field(..., ge=-180.0, le=180.0)
    lat: float = Field(..., ge=-90.0, le=90.0)


@app.post("/boundary/detect-all")
async def boundary_detect_all(req: ScanFieldsRequest) -> dict[str, Any]:
    try:
        engine = os.getenv("BOUNDARY_ENGINE", "ftw_rgb")
        if engine == "ftw_rgb" and is_ftw_rgb_available():
            return await detect_all_fields_ftw_rgb(lng=req.lng, lat=req.lat)
        return await detect_all_fields_in_view(lng=req.lng, lat=req.lat)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Multi-field scan failed: {exc}") from exc


@app.post("/crop-doctor/analyze-image")
async def crop_doctor_analyze_image(
    file: UploadFile = File(...),
    crop_name: str = Form(default="Crop"),
    notes: str = Form(default=""),
) -> dict[str, Any]:
    content = await _read_upload(file)
    return await run_model(lambda: analyze_plant_image(content, crop_name=crop_name, notes=notes))
