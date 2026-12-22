"""Autonomous Multi-Model Plant, Pest & Endangered Flora AI for IO Crop Doctor.

Combines FOUR complementary vision engines with zero manual inputs:
  1. `weights/plant.pt` — YOLO11 PlantDoc 29-class disease & leaf detector.
  2. `weights/endangered.pt` — YOLO11 18-class Endangered Indian Flora detector.
  3. `weights/best.pt` — YOLO11 102-class Agricultural Pest detector.
  4. `linkanjarad/mobilenet_v2_1.0_224-plant-disease-identification` — 38-class
     deep-learning plant species & disease classifier (Apple Silicon MPS / CUDA / CPU).
  5. OpenCV foliage + lesion/chlorosis segmentation for spatial stress localization.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import torch
from PIL import Image

from app.inference import open_upright_rgb

WEIGHTS_DIR = Path(__file__).resolve().parent.parent / "weights"
HF_PLANT_MODEL_ID = "linkanjarad/mobilenet_v2_1.0_224-plant-disease-identification"

_PLANT_PROCESSOR: Any = None
_PLANT_MODEL: Any = None
_PLANT_DEVICE: str = "cpu"
_YOLO_MODELS: dict[str, Any] = {}


def _select_device() -> str:
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def _get_yolo_model(stem: str) -> Any | None:
    """Lazy-load a YOLO11 .pt model from weights/<stem>.pt if present."""
    if stem in _YOLO_MODELS:
        return _YOLO_MODELS[stem]
    weight_path = WEIGHTS_DIR / f"{stem}.pt"
    if not weight_path.exists():
        _YOLO_MODELS[stem] = None
        return None
    try:
        from ultralytics import YOLO

        _YOLO_MODELS[stem] = YOLO(str(weight_path), task="detect")
    except Exception:
        _YOLO_MODELS[stem] = None
    return _YOLO_MODELS[stem]


def _run_yolo_detector(
    stem: str,
    pil_img: Image.Image,
    conf_thresh: float,
    category: str,
    color: str,
    max_boxes: int = 5,
) -> list[dict[str, Any]]:
    """Run YOLO11 detection and return normalized [x1, y1, x2, y2] boxes."""
    yolo = _get_yolo_model(stem)
    if yolo is None:
        return []
    device = _select_device()
    results = yolo.predict(pil_img, conf=conf_thresh, imgsz=640, device=device, verbose=False)
    if not results:
        return []
    r = results[0]
    if r.boxes is None or len(r.boxes) == 0:
        return []

    orig_w, orig_h = pil_img.size
    out: list[dict[str, Any]] = []
    # Sort by confidence descending
    boxes_data = sorted(
        zip(
            r.boxes.xyxy.cpu().tolist(),
            r.boxes.conf.cpu().tolist(),
            r.boxes.cls.cpu().tolist(),
        ),
        key=lambda item: item[1],
        reverse=True,
    )
    for xyxy, conf, cls_idx in boxes_data[:max_boxes]:
        raw_name = str(yolo.names.get(int(cls_idx), f"class_{int(cls_idx)}")).replace("_", " ").strip()
        x1, y1, x2, y2 = xyxy
        out.append(
            {
                "id": f"yolo-{stem}-{len(out) + 1}",
                "label": raw_name,
                "category": category,
                "color": color,
                "confidence": round(float(conf), 3),
                "source_model": f"{stem}.pt",
                "box": [
                    round(max(0.0, x1 / max(1, orig_w)), 4),
                    round(max(0.0, y1 / max(1, orig_h)), 4),
                    round(min(1.0, x2 / max(1, orig_w)), 4),
                    round(min(1.0, y2 / max(1, orig_h)), 4),
                ],
            }
        )
    return out


def _get_plant_classifier() -> tuple[Any, Any, str]:
    global _PLANT_PROCESSOR, _PLANT_MODEL, _PLANT_DEVICE
    if _PLANT_MODEL is not None:
        return _PLANT_PROCESSOR, _PLANT_MODEL, _PLANT_DEVICE

    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
    from transformers import AutoModelForImageClassification, MobileNetV2ImageProcessor

    _PLANT_DEVICE = _select_device()
    _PLANT_PROCESSOR = MobileNetV2ImageProcessor.from_pretrained(HF_PLANT_MODEL_ID)
    _PLANT_MODEL = AutoModelForImageClassification.from_pretrained(HF_PLANT_MODEL_ID).to(_PLANT_DEVICE)
    _PLANT_MODEL.eval()
    return _PLANT_PROCESSOR, _PLANT_MODEL, _PLANT_DEVICE


def _parse_plant_and_condition(raw_label: str) -> tuple[str, str, bool]:
    """Extract clean (plant_name, condition_name, is_healthy) from the 38-class AI label."""
    label = raw_label.strip()
    lower = label.lower()
    is_healthy = "healthy" in lower

    known_crops = [
        "Tomato",
        "Potato",
        "Corn",
        "Apple",
        "Grape",
        "Bell Pepper",
        "Pepper",
        "Peach",
        "Cherry",
        "Strawberry",
        "Orange",
        "Squash",
        "Soybean",
        "Blueberry",
        "Raspberry",
    ]
    detected_plant = "Plant"
    for crop in known_crops:
        if crop.lower() in lower:
            detected_plant = crop
            break

    if is_healthy:
        return detected_plant, "Healthy", True

    # Strip leading crop name / "with" to get clean condition name
    cond = re.sub(
        rf"^{re.escape(detected_plant)}s?\b\s*(?:\([^)]*\)\s*)?(?:with\s+)?", "", label, flags=re.IGNORECASE
    ).strip()
    return detected_plant, cond or label, False


def _classify_plant_ai(pil_img: Image.Image, preferred_plant: str | None = None) -> dict[str, Any]:
    """Run pretrained 38-class deep-learning plant & disease classifier.
    If `preferred_plant` is strongly identified by YOLO11 (e.g. Tomato at 94%),
    constrain/re-rank predictions to that crop so mismatched species never leak."""
    processor, model, device = _get_plant_classifier()
    inputs = processor(images=pil_img, return_tensors="pt")
    inputs = {k: v.to(device) for k, v in inputs.items()}
    with torch.no_grad():
        logits = model(**inputs).logits
        probs = torch.softmax(logits, dim=-1)[0]

    all_probs = probs.cpu().tolist()
    ranked_indices = sorted(range(len(all_probs)), key=lambda idx: all_probs[idx], reverse=True)

    if preferred_plant:
        pref_lower = preferred_plant.lower()
        matching_indices = [
            idx for idx in ranked_indices if pref_lower in model.config.id2label[int(idx)].lower()
        ]
        if matching_indices:
            ranked_indices = matching_indices + [i for i in ranked_indices if i not in matching_indices]

    top_predictions: list[dict[str, Any]] = []
    for idx in ranked_indices[:3]:
        raw_lbl = model.config.id2label[int(idx)]
        plant, cond, is_healthy = _parse_plant_and_condition(raw_lbl)
        top_predictions.append(
            {
                "raw_label": raw_lbl,
                "plant": plant,
                "condition": cond,
                "is_healthy": is_healthy,
                "confidence": round(float(all_probs[idx]), 3),
            }
        )

    best = top_predictions[0]
    return {
        "model_name": "PlantDisease-MobileNetV2-38",
        "device": device,
        "detected_plant": best["plant"],
        "detected_condition": best["condition"],
        "is_healthy": best["is_healthy"],
        "confidence": best["confidence"],
        "top_predictions": top_predictions,
    }


def _box_iou(a: list[float], b: list[float]) -> float:
    ax1, ay1, ax2, ay2 = a
    bx1, by1, bx2, by2 = b
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    if inter <= 0:
        return 0.0
    area_a = max(1e-6, (ax2 - ax1) * (ay2 - ay1))
    area_b = max(1e-6, (bx2 - bx1) * (by2 - by1))
    return inter / (area_a + area_b - inter)


def _dedupe_boxes(boxes: list[dict[str, Any]], iou_thresh: float = 0.45, limit: int = 3) -> list[dict[str, Any]]:
    kept: list[dict[str, Any]] = []
    for box in boxes:
        if any(_box_iou(box["box"], k["box"]) > iou_thresh for k in kept):
            continue
        kept.append(box)
        if len(kept) >= limit:
            break
    return kept


def _extract_plant_from_yolo_label(label: str) -> str | None:
    # The PlantDoc dataset spells it "Soyabean".
    low = label.lower().replace("soyabean", "soybean")
    for crop in (
        "Tomato", "Potato", "Corn", "Apple", "Grape", "Bell Pepper", "Pepper",
        "Peach", "Cherry", "Strawberry", "Orange", "Squash", "Soybean", "Blueberry", "Raspberry",
    ):
        if crop.lower().replace(" ", "_") in low or crop.lower() in low:
            return crop
    return None


def analyze_plant_image(
    image_bytes: bytes,
    crop_name: str = "",
    notes: str = "",
) -> dict[str, Any]:
    pil_img = open_upright_rgb(image_bytes)
    orig_w, orig_h = pil_img.size

    # 1. Run YOLO11 .pt Ensemble first (plant.pt + endangered.pt + best.pt) for high-precision species & boxes
    yolo_plant_boxes = _dedupe_boxes(
        _run_yolo_detector("plant", pil_img, conf_thresh=0.30, category="plant_disease", color="#16a34a", max_boxes=6),
        iou_thresh=0.45,
        limit=3,
    )
    yolo_endangered_boxes = _dedupe_boxes(
        _run_yolo_detector("endangered", pil_img, conf_thresh=0.50, category="endangered_species", color="#9333ea", max_boxes=3),
        iou_thresh=0.45,
        limit=2,
    )
    yolo_pest_boxes = _dedupe_boxes(
        _run_yolo_detector("best", pil_img, conf_thresh=0.35, category="pest", color="#dc2626", max_boxes=4),
        iou_thresh=0.45,
        limit=2,
    )

    # Determine dominant species from YOLO11 plant.pt (when confident >= 0.55)
    preferred_plant: str | None = None
    if yolo_plant_boxes and yolo_plant_boxes[0]["confidence"] >= 0.55:
        preferred_plant = _extract_plant_from_yolo_label(yolo_plant_boxes[0]["label"])

    # 2. Run MobileNetV2-38 Disease Classifier (constrained to YOLO-confirmed species when available)
    ai_cls = _classify_plant_ai(pil_img, preferred_plant=preferred_plant)
    detected_plant = preferred_plant or ai_cls["detected_plant"]
    detected_condition = ai_cls["detected_condition"]
    is_healthy = ai_cls["is_healthy"]
    ensemble_confidence = max(ai_cls["confidence"], yolo_plant_boxes[0]["confidence"] if yolo_plant_boxes else 0.0)

    # If plant.pt specifically detected a disease (not just "<Crop> leaf"), prioritize that condition
    if yolo_plant_boxes:
        top_yp = yolo_plant_boxes[0]
        lbl = top_yp["label"]
        is_generic_leaf = "leaf" in lbl.lower() and not any(
            k in lbl.lower() for k in ("spot", "blight", "rust", "scab", "mold", "virus", "mildew", "rot", "mite")
        )
        if is_generic_leaf and top_yp["confidence"] >= 0.65:
            # PlantDoc "Tomato leaf" means healthy-looking leaf; if MobileNetV2-38 crop-filtered confidence is low, treat as Healthy
            if ai_cls["confidence"] < 0.45:
                detected_condition = "Healthy"
                is_healthy = True
        elif not is_generic_leaf and top_yp["confidence"] >= 0.45:
            top_yp["color"] = "#f97316"
            detected_condition = lbl
            is_healthy = False

    # 2. Resize for fast OpenCV bounding-box localization
    max_dim = 800
    scale = min(1.0, max_dim / max(orig_w, orig_h))
    w = max(64, int(round(orig_w * scale)))
    h = max(64, int(round(orig_h * scale)))
    rgb = np.asarray(pil_img.resize((w, h), Image.Resampling.BILINEAR), dtype=np.uint8)
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)

    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    brightness = float(np.mean(gray))
    quality_ok = sharpness >= 25.0 and 30.0 <= brightness <= 235.0

    # 3. Foliage & Stress Region Bounding Boxes
    foliage_mask = cv2.inRange(hsv, np.array([15, 25, 25]), np.array([98, 255, 255]))
    k_med = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    foliage_mask = cv2.morphologyEx(foliage_mask, cv2.MORPH_CLOSE, k_med)
    foliage_area = max(1, int(cv2.countNonZero(foliage_mask)))

    yellow_mask = cv2.inRange(hsv, np.array([16, 45, 55]), np.array([34, 255, 255]))
    yellow_mask = cv2.bitwise_and(yellow_mask, foliage_mask)

    leaf_region = cv2.dilate(foliage_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
    spot_mask = cv2.inRange(hsv, np.array([4, 35, 20]), np.array([22, 255, 165]))
    spot_mask = cv2.bitwise_and(spot_mask, leaf_region)

    k_small = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    yellow_mask = cv2.morphologyEx(yellow_mask, cv2.MORPH_OPEN, k_small)
    spot_mask = cv2.morphologyEx(spot_mask, cv2.MORPH_OPEN, k_small)

    detections: list[dict[str, Any]] = []
    # Add YOLO11 .pt detections first (highest spatial precision)
    detections.extend(yolo_endangered_boxes)
    detections.extend(yolo_pest_boxes)
    detections.extend(yolo_plant_boxes)
    min_box_area = max(140, int(w * h * 0.0025))

    # Main plant/leaf outer bounding box only if YOLO plant.pt did not already localize the leaves
    if not yolo_plant_boxes:
        foliage_contours, _ = cv2.findContours(foliage_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if foliage_contours:
            main_cnt = max(foliage_contours, key=cv2.contourArea)
            if cv2.contourArea(main_cnt) > (w * h * 0.04):
                fx, fy, fw, fh = cv2.boundingRect(main_cnt)
                detections.append(
                    {
                        "id": "det-plant",
                        "label": f"{detected_plant} · {detected_condition}",
                        "category": "healthy_plant" if is_healthy else "detected_plant",
                        "color": "#10b981" if is_healthy else "#f97316",
                        "confidence": round(ensemble_confidence, 3),
                        "box": [
                            round(fx / w, 4),
                            round(fy / h, 4),
                            round((fx + fw) / w, 4),
                            round((fy + fh) / h, 4),
                        ],
                    }
                )

    def _collect_boxes(mask: np.ndarray, label: str, category: str, color: str) -> int:
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        contours = sorted(contours, key=cv2.contourArea, reverse=True)
        total_px = 0
        added = 0
        for cnt in contours:
            area = float(cv2.contourArea(cnt))
            if area < min_box_area:
                continue
            x, y, bw, bh = cv2.boundingRect(cnt)
            if (bw * bh) > (w * h * 0.72):
                continue
            total_px += int(area)
            conf = round(min(0.95, 0.60 + (area / max(1.0, bw * bh)) * 0.32), 2)
            detections.append(
                {
                    "id": f"det-{len(detections) + 1}",
                    "label": label,
                    "category": category,
                    "color": color,
                    "confidence": conf,
                    "box": [
                        round(x / w, 4),
                        round(y / h, 4),
                        round((x + bw) / w, 4),
                        round((y + bh) / h, 4),
                    ],
                }
            )
            added += 1
            if added >= 2:
                break
        return total_px

    yellow_px = 0
    spot_px = 0
    if not is_healthy:
        spot_px = _collect_boxes(spot_mask, f"{detected_condition} Spot", "lesion", "#ef4444")
        yellow_px = _collect_boxes(yellow_mask, "Chlorosis / Yellowing", "chlorosis", "#eab308")
    else:
        yellow_px = _collect_boxes(yellow_mask, "Mild Yellowing", "chlorosis", "#eab308")

    stressed_pct = round(min(100.0, ((yellow_px + spot_px) / foliage_area) * 100.0), 1)

    possibilities: list[dict[str, Any]] = []
    if yolo_endangered_boxes:
        top_end = yolo_endangered_boxes[0]
        possibilities.append(
            {
                "title": f"Protected / Endangered Flora Alert: {top_end['label']}",
                "likelihood": f"{round(top_end['confidence'] * 100)}% YOLO11 match (endangered.pt)",
                "explanation": f"The endangered-flora model (`endangered.pt`) detected {top_end['label']}. Avoid clearing or spraying harsh chemicals near this specimen.",
                "next_steps": [
                    "Mark this zone for conservation / non-destructive management.",
                    "Verify species locally with forest or biodiversity officials if applicable.",
                ],
            }
        )
    if yolo_pest_boxes:
        top_pest = yolo_pest_boxes[0]
        possibilities.append(
            {
                "title": f"Pest Detected: {top_pest['label']}",
                "likelihood": f"{round(top_pest['confidence'] * 100)}% YOLO11 match (best.pt)",
                "explanation": f"The 102-class pest detector (`best.pt`) localized {top_pest['label']} on the crop.",
                "next_steps": [
                    "Inspect neighboring plants and undersides of leaves for larvae or egg clusters.",
                    "Use targeted pheromone traps or bio-pesticides (e.g., Neem oil) before broad spraying.",
                ],
            }
        )
    if is_healthy:
        possibilities.append(
            {
                "title": f"{detected_plant} — Healthy Foliage",
                "likelihood": f"{round(ai_cls['confidence'] * 100)}% AI match",
                "explanation": f"AI automatically identified this plant as {detected_plant} with healthy-looking leaves and no major disease lesions.",
                "next_steps": [
                    "Continue routine irrigation and weekly field checks.",
                    "If lower leaves or stems look weak, photograph them separately in daylight.",
                ],
            }
        )
    else:
        possibilities.append(
            {
                "title": f"{detected_plant} — {detected_condition}",
                "likelihood": f"{round(ai_cls['confidence'] * 100)}% AI match",
                "explanation": f"AI automatically identified this crop as {detected_plant} showing visual patterns consistent with {detected_condition}. Highlighted boxes mark the affected leaf regions.",
                "next_steps": [
                    "Inspect 8–10 neighboring plants in the same area to see how widely symptoms have spread.",
                    "Check leaf undersides and avoid late-evening overhead watering.",
                    "Confirm physically with a local agronomist before applying any treatment.",
                ],
            }
        )
        if len(ai_cls["top_predictions"]) > 1 and ai_cls["top_predictions"][1]["confidence"] >= 0.08:
            alt = ai_cls["top_predictions"][1]
            possibilities.append(
                {
                    "title": f"Alternative Match: {alt['plant']} — {alt['condition']}",
                    "likelihood": f"{round(alt['confidence'] * 100)}% AI match",
                    "explanation": "Visual symptoms can overlap between related crop conditions. Compare both possibilities during your physical field check.",
                    "next_steps": [
                        "Verify whether spotting starts on older lower leaves or newer upper shoots.",
                        "Cross-check recent humidity and rainfall in Weather & Environment.",
                    ],
                }
            )

    active_models = ["PlantDisease-MobileNetV2-38"]
    for stem in ("plant", "endangered", "best"):
        if _get_yolo_model(stem) is not None:
            active_models.append(f"YOLO11-{stem}.pt")

    return {
        "width": orig_w,
        "height": orig_h,
        "quality_passed": quality_ok,
        "sharpness_score": round(sharpness, 1),
        "foliage_detected": foliage_area > int(w * h * 0.03),
        "stressed_area_pct": stressed_pct,
        "detection_count": len(detections),
        "detections": detections,
        "endangered_detected": len(yolo_endangered_boxes) > 0,
        "endangered_species": [b["label"] for b in yolo_endangered_boxes],
        "pests_detected": [b["label"] for b in yolo_pest_boxes],
        "crop_name": detected_plant,
        "detected_condition": detected_condition,
        "is_healthy": is_healthy,
        "ai_confidence": ensemble_confidence,
        "ai_model": " + ".join(active_models),
        "top_predictions": ai_cls["top_predictions"],
        "possibilities": possibilities,
        "disclaimer": "AI visual screening guidance only. Confirm physically in the field and consult an agronomist before spraying.",
    }
