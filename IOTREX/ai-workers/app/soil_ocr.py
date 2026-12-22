"""Phase 7 — Soil Report OCR & Unit-Preserving Lab Parameter Parser.

Never fabricates soil values. Preserves original units from the lab report and
always returns `verification_required: True` so the farmer must confirm every
extracted parameter before it enters the Digital Farm Twin.
"""

from __future__ import annotations

import io
import re
from typing import Any

from pypdf import PdfReader

from app.inference import InvalidUploadError, open_image

MASS_UNITS = r"kg/ha|ppm|mg/kg"

# Text allowed between a parameter name and its value: notes in brackets such as "(1:2.5)" or
# "(P2O5)", soil:water ratios and oxide formulas all contain digits that are not the measurement.
_GAP = r"(?P<gap>(?:\([^)]{0,30}\)|\b1\s*:\s*\d+(?:\.\d+)?|\b(?:P2O5|K2O|SO4)\b|[^0-9(]){0,25}?)"


def _pattern(names: str, units: str) -> re.Pattern[str]:
    return re.compile(
        rf"\b(?:{names})\b{_GAP}(?P<value>\d+(?:\.\d+)?)(?!\s*:\s*\d)\s*(?P<unit>{units})?",
        re.IGNORECASE,
    )


def _spec(key: str, label: str, default_unit: str, names: str, units: str) -> dict[str, Any]:
    return {
        "key": key,
        "label": label,
        "default_unit": default_unit,
        "regex": _pattern(names, units),
        "unit_regex": re.compile(units, re.IGNORECASE),
    }


SOIL_PARAMETER_PATTERNS: list[dict[str, Any]] = [
    # "pH" has no unit; the pattern never matches so the default is used.
    _spec("ph", "Soil pH", "pH", r"pH", r"(?!)"),
    _spec("ec", "Electrical Conductivity (EC)", "dS/m", r"EC|Electrical\s+Conductivity", r"dS/m|mS/cm|µS/cm|uS/cm"),
    _spec("organic_carbon", "Organic Carbon (OC)", "%", r"Organic\s+Carbon|OC", r"%|g/kg"),
    _spec("nitrogen", "Available Nitrogen (N)", "kg/ha", r"Nitrogen", MASS_UNITS),
    _spec("phosphorus", "Available Phosphorus (P)", "kg/ha", r"Phosphorus", MASS_UNITS),
    _spec("potassium", "Available Potassium (K)", "kg/ha", r"Potassium", MASS_UNITS),
    _spec("sulphur", "Available Sulphur (S)", "ppm", r"Sulphur|Sulfur", MASS_UNITS),
    _spec("zinc", "Zinc (Zn)", "ppm", r"Zinc", MASS_UNITS),
    _spec("iron", "Iron (Fe)", "ppm", r"Iron", MASS_UNITS),
    _spec("manganese", "Manganese (Mn)", "ppm", r"Manganese", MASS_UNITS),
    _spec("copper", "Copper (Cu)", "ppm", r"Copper", MASS_UNITS),
    _spec("boron", "Boron (B)", "ppm", r"Boron", MASS_UNITS),
]


def parse_soil_text(raw_text: str) -> dict[str, Any]:
    """Parse soil lab parameters from extracted text while preserving original units."""
    extracted: list[dict[str, Any]] = []
    for spec in SOIL_PARAMETER_PATTERNS:
        match = spec["regex"].search(raw_text)
        if not match:
            continue
        # Units appear after the value ("245 kg/ha") or in the heading ("Nitrogen (kg/ha) 245").
        unit = match.group("unit")
        if not unit:
            heading_unit = spec["unit_regex"].search(match.group("gap"))
            unit = heading_unit.group(0) if heading_unit and heading_unit.group(0) else None
        extracted.append(
            {
                "parameter_key": spec["key"],
                "label": spec["label"],
                "value": float(match.group("value")),
                "original_unit": unit or spec["default_unit"],
                "confidence": 0.90 if unit else 0.72,
                "farmer_verified": False,
            }
        )

    return {
        "parameters": extracted,
        "extracted_count": len(extracted),
        "verification_required": True,
        "uncertainty_code": None if extracted else "OCR_LOW_CONFIDENCE",
    }


def extract_soil_report_from_bytes(file_bytes: bytes, filename: str) -> dict[str, Any]:
    """Extract text from PDF or report image and parse soil parameters."""
    lower = filename.lower()
    if lower.endswith(".pdf"):
        try:
            reader = PdfReader(io.BytesIO(file_bytes))
            pages_text = [page.extract_text() or "" for page in reader.pages]
        except Exception as exc:  # pypdf raises many error types for damaged or locked files
            raise InvalidUploadError("This PDF is damaged or password protected and cannot be read.") from exc
        raw_text = "\n".join(pages_text).strip()
        if not raw_text:
            return {
                "ocr_engine": "pypdf_text",
                "classification": "REAL",
                "parameters": [],
                "extracted_count": 0,
                "verification_required": True,
                "uncertainty_code": "OCR_LOW_CONFIDENCE",
                "note": "Scanned PDF has no embedded text layer; install PaddleOCR worker or enter values manually.",
            }
        parsed = parse_soil_text(raw_text)
        return {
            "ocr_engine": "pypdf_text",
            "classification": "REAL",
            "raw_char_count": len(raw_text),
            **parsed,
        }

    open_image(file_bytes)

    # Image upload: check if PaddleOCR is installed, otherwise be honest
    try:
        from paddleocr import PaddleOCR  # type: ignore

        ocr = PaddleOCR(use_angle_cls=True, lang="en", show_log=False)
        result = ocr.ocr(file_bytes, cls=True)
        lines = [line[1][0] for page in (result or []) for line in (page or [])]
        parsed = parse_soil_text("\n".join(lines))
        return {
            "ocr_engine": "paddleocr",
            "classification": "REAL",
            **parsed,
        }
    except ImportError:
        return {
            "ocr_engine": "paddleocr_not_installed",
            "classification": "UNAVAILABLE",
            "parameters": [],
            "extracted_count": 0,
            "verification_required": True,
            "uncertainty_code": "OCR_LOW_CONFIDENCE",
            "note": "Image OCR requires PaddleOCR runtime; upload a digital lab PDF or enter parameters manually for verification.",
        }
