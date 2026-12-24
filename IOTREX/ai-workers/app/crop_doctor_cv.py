"""Plant, disease and pest check for IO Crop Doctor.

  1. `weights/plant.pt`: YOLO11 leaf and disease detector (PlantDoc, 29 classes).
  2. `weights/best.pt`: YOLO11 pest detector (102 classes).
  3. `linkanjarad/mobilenet_v2_1.0_224-plant-disease-identification`: 38-class leaf classifier,
     used as a second opinion on diseases.
  4. OpenCV colour masks, to tell whether there is any plant in the photo.

`endangered.pt` from the older project is left out on purpose: in tests it reported blight on a
healthy tomato and called corn a protected plant.
"""

from __future__ import annotations

import logging
import os
import re
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import torch
from PIL import Image

from app.inference import open_upright_rgb

logger = logging.getLogger("uvicorn.error")

WEIGHTS_DIR = Path(__file__).resolve().parent.parent / "weights"
# The classifier always names some plant, even for a photo of a wall. Without leaf-coloured area
# its answer only counts from this confidence; dried brown leaves score above it.
MIN_CONFIDENCE_WITHOUT_FOLIAGE = 0.4
# A leaf box below this is ignored; a crop is only named from the higher value.
MIN_LEAF_BOX_CONFIDENCE = 0.45
MIN_CROP_CONFIDENCE = 0.65
# The classifier was trained on single leaves in a lab. On field photos it is often wrong at 40-70%,
# so it may only decide alone when it is nearly certain.
MIN_CLASSIFIER_ALONE = 0.85
# Share of the classifier's probability that must also be on a disease of the same crop.
MIN_DISEASE_AGREEMENT = 0.4
# From here the leaf detector names a disease without the classifier, which knows only lab photos. On the
# 236 PlantDoc test photos this gave more right answers at the same accuracy (about 75%).
MIN_DISEASE_ALONE = 0.75
# The detector has no healthy class for these (or hardly knows it), so it must be surer.
CROPS_WITHOUT_HEALTHY = {"Corn", "Squash", "Potato"}
MIN_DISEASE_ALONE_WITHOUT_HEALTHY = 0.85
# A weaker match is still shown to the farmer, but only as a possibility.
MIN_POSSIBLE = 0.5
# Pests are small, so they are searched at a higher resolution. Below 70% the 102-class pest model
# also "finds" insects on healthy leaves.
PEST_IMAGE_SIZE = 960
MIN_PEST_CONFIDENCE = 0.7
# Everyday names for the model's scientific labels; the rest are shown as the model names them.
PEST_NAMES = {
    "Nipaecoccus vastalor": "Mealybug",
    "Pseudococcus comstocki Kuwana": "Mealybug",
    "Icerya purchasi Maskell": "Cottony cushion scale",
    "Trialeurodes vaporariorum": "Whitefly",
    "Scirtothrips dorsalis Hood": "Chilli thrips",
    "Prodenia litura": "Tobacco caterpillar",
    "Dacus dorsalis(Hendel)": "Fruit fly",
}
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
        if stem == "plant":
            logger.warning("weights/plant.pt is missing: Crop Doctor will be unsure about most field photos.")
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
    imgsz: int = 640,
) -> list[dict[str, Any]]:
    """Run YOLO11 detection and return normalized [x1, y1, x2, y2] boxes."""
    yolo = _get_yolo_model(stem)
    if yolo is None:
        return []
    device = _select_device()
    results = yolo.predict(pil_img, conf=conf_thresh, imgsz=imgsz, device=device, verbose=False)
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
        "all_predictions": [(model.config.id2label[i], float(p)) for i, p in enumerate(all_probs)],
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


def _parse_detector_label(label: str) -> tuple[str, str, bool]:
    """'Tomato leaf late blight' -> ('Tomato', 'Late Blight', False); 'Tomato leaf' -> healthy-looking."""
    plant = _extract_plant_from_yolo_label(label) or "Plant"
    rest = label.lower().replace("_", " ").replace("soyabean", "soybean").replace(plant.lower(), " ")
    condition = " ".join(w for w in rest.split() if w not in ("leaf", "leaves")).title()
    return plant, condition or "Healthy", not condition


def _single_box(
    found: list[dict[str, Any]], foliage_mask: np.ndarray, label: str, color: str, confidence: float
) -> list[dict[str, Any]]:
    """One box around everything found (pests or leaves), or else around the largest green area."""
    if found:
        boxes = np.array([b["box"] for b in found])
        box = [*boxes[:, :2].min(axis=0), *boxes[:, 2:].max(axis=0)]
    else:
        h, w = foliage_mask.shape
        contours, _ = cv2.findContours(foliage_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        largest = max(contours, key=cv2.contourArea, default=None)
        if largest is None or cv2.contourArea(largest) <= w * h * 0.04:
            return []
        x, y, bw, bh = cv2.boundingRect(largest)
        box = [x / w, y / h, (x + bw) / w, (y + bh) / h]
    return [{"id": "det-plant", "label": label, "category": "plant", "color": color,
             "confidence": round(confidence, 3), "box": [round(float(v), 4) for v in box]}]


def _judge(leaf_boxes: list[dict[str, Any]], ai_cls: dict[str, Any]) -> tuple[str, str, bool, float] | None:
    """Decide on (plant, condition, is_healthy, confidence), or None when the evidence is too weak.

    A disease is named when both models see one, or when the leaf detector is sure enough by itself.
    It has no healthy class for some crops and reports a disease on healthy corn, so there it must be surer.
    """
    if not leaf_boxes:
        if ai_cls["confidence"] < MIN_CLASSIFIER_ALONE:
            return None
        return ai_cls["detected_plant"], ai_cls["detected_condition"], ai_cls["is_healthy"], ai_cls["confidence"]

    parsed = [(*_parse_detector_label(b["label"]), b["confidence"]) for b in leaf_boxes]
    plant = parsed[0][0]
    if parsed[0][3] < MIN_CROP_CONFIDENCE or plant == "Plant":
        return None
    same_crop = [(_parse_plant_and_condition(label), p) for label, p in ai_cls["all_predictions"]]
    disease_share = sum(p for (crop, _, healthy), p in same_crop if crop == plant and not healthy)
    diseased = next((d for d in parsed if d[0] == plant and not d[2]), None)

    alone = MIN_DISEASE_ALONE_WITHOUT_HEALTHY if plant in CROPS_WITHOUT_HEALTHY else MIN_DISEASE_ALONE
    if diseased and (disease_share >= MIN_DISEASE_AGREEMENT or diseased[3] >= alone):
        return plant, diseased[1], False, diseased[3]
    # The detector is not sure enough, or only the classifier sees a disease. The classifier reaches 70% on healthy field photos,
    # so it needs to be nearly certain before it can overrule healthy-looking leaves.
    if diseased or disease_share >= MIN_CLASSIFIER_ALONE:
        return None
    return plant, "Healthy", True, parsed[0][3]


def _best_guess(leaf_boxes: list[dict[str, Any]]) -> tuple[str, str, float] | None:
    """(plant, condition, confidence) to show as a possibility when `_judge` could not decide."""
    if not leaf_boxes or leaf_boxes[0]["confidence"] < MIN_POSSIBLE:
        return None
    plant, condition, healthy = _parse_detector_label(leaf_boxes[0]["label"])
    if plant == "Plant":
        return None
    # Healthy is never suggested here: the other model saw a disease, or the match is weak.
    return plant, "Not sure" if healthy else f"Possible {condition}", leaf_boxes[0]["confidence"]


DISCLAIMER = "AI visual screening guidance only. Confirm physically in the field and consult an agronomist before spraying."


def _no_plant_result(width: int, height: int, quality_ok: bool, sharpness: float) -> dict[str, Any]:
    """Same shape as a normal result, without a plant name or a health verdict."""
    return {
        "width": width,
        "height": height,
        "quality_passed": quality_ok,
        "sharpness_score": round(sharpness, 1),
        "foliage_detected": False,
        "plant_detected": False,
        "certain": False,
        "stressed_area_pct": 0.0,
        "detection_count": 0,
        "detections": [],
        "pests_detected": [],
        "crop_name": "",
        "detected_condition": "No plant found",
        "is_healthy": False,
        "ai_confidence": 0.0,
        "ai_model": "PlantDisease-MobileNetV2-38",
        "top_predictions": [],
        "possibilities": [],
        "disclaimer": DISCLAIMER,
    }


def analyze_plant_image(
    image_bytes: bytes,
    crop_name: str = "",
    notes: str = "",
) -> dict[str, Any]:
    pil_img = open_upright_rgb(image_bytes)
    orig_w, orig_h = pil_img.size

    # 1. Find leaves (plant.pt) and pests (best.pt)
    yolo_plant_boxes = _dedupe_boxes(
        _run_yolo_detector("plant", pil_img, conf_thresh=0.30, category="plant_disease", color="#16a34a", max_boxes=6),
        iou_thresh=0.45,
        limit=6,
    )
    pest_boxes = _run_yolo_detector(
        "best", pil_img, conf_thresh=MIN_PEST_CONFIDENCE, category="pest", color="#dc2626", max_boxes=6, imgsz=PEST_IMAGE_SIZE
    )
    for box in pest_boxes:
        box["label"] = PEST_NAMES.get(box["label"], box["label"])

    leaf_boxes = [b for b in yolo_plant_boxes if b["confidence"] >= MIN_LEAF_BOX_CONFIDENCE]
    preferred_plant = _extract_plant_from_yolo_label(leaf_boxes[0]["label"]) if leaf_boxes else None

    # 2. Run the disease classifier and compare it with the leaf detector
    ai_cls = _classify_plant_ai(pil_img, preferred_plant=preferred_plant)
    verdict = _judge(leaf_boxes, ai_cls)
    certain = verdict is not None
    guess = None if certain else _best_guess(leaf_boxes)
    if verdict:
        detected_plant, detected_condition, is_healthy, confidence = verdict
    elif guess:
        detected_plant, detected_condition, confidence = guess
        is_healthy = False
    else:
        detected_plant, detected_condition, is_healthy = "Not sure", "Not sure", False
        confidence = max(ai_cls["confidence"], leaf_boxes[0]["confidence"] if leaf_boxes else 0.0)

    if pest_boxes:
        # A visible insect matters more than the leaf result, and often is what confused it.
        detected_plant = verdict[0] if verdict else "Unknown plant"
        detected_condition = f"Possible pest: {pest_boxes[0]['label']}"
        is_healthy, certain, confidence = False, True, pest_boxes[0]["confidence"]

    # Matches come from the detector when it found leaves, otherwise from the classifier.
    top_predictions = ai_cls["top_predictions"]
    if pest_boxes:
        top_predictions = [{"raw_label": pest_boxes[0]["label"], "plant": detected_plant, "condition": detected_condition,
                            "is_healthy": False, "confidence": confidence}]
    elif leaf_boxes:
        top_predictions = []
        for box in leaf_boxes:
            plant, condition, healthy = _parse_detector_label(box["label"])
            box["color"] = "#10b981" if healthy else "#f97316"
            if all((p["plant"], p["condition"]) != (plant, condition) for p in top_predictions):
                top_predictions.append(
                    {"raw_label": f"{plant} {condition}", "plant": plant, "condition": condition,
                     "is_healthy": healthy, "confidence": box["confidence"]}
                )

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
    foliage_detected = foliage_area > int(w * h * 0.03)

    found_by_detector = bool(leaf_boxes or pest_boxes)
    if not foliage_detected and not found_by_detector and ai_cls["confidence"] < MIN_CONFIDENCE_WITHOUT_FOLIAGE:
        return _no_plant_result(orig_w, orig_h, quality_ok, sharpness)

    yellow_mask = cv2.inRange(hsv, np.array([16, 45, 55]), np.array([34, 255, 255]))
    yellow_mask = cv2.bitwise_and(yellow_mask, foliage_mask)

    leaf_region = cv2.dilate(foliage_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)))
    spot_mask = cv2.inRange(hsv, np.array([4, 35, 20]), np.array([22, 255, 165]))
    spot_mask = cv2.bitwise_and(spot_mask, leaf_region)

    k_small = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    yellow_mask = cv2.morphologyEx(yellow_mask, cv2.MORPH_OPEN, k_small)
    spot_mask = cv2.morphologyEx(spot_mask, cv2.MORPH_OPEN, k_small)

    label = pest_boxes[0]["label"] if pest_boxes else f"{detected_plant} · {detected_condition}" if certain or guess else "Not sure"
    color = "#eab308" if not certain else "#10b981" if is_healthy else "#f97316"
    detections = _single_box(pest_boxes or leaf_boxes, foliage_mask, label, color, confidence)

    # Colour alone cannot tell a leaf spot from brown soil behind the leaf, so it is never drawn as a
    # box. It only estimates the share for a clear single-leaf photo; otherwise diseased leaves count.
    if not certain or is_healthy or pest_boxes:
        stressed_pct = 0.0
    elif leaf_boxes:
        areas = [((b["box"][2] - b["box"][0]) * (b["box"][3] - b["box"][1]), b["color"] == "#f97316") for b in leaf_boxes]
        stressed_pct = round(100.0 * sum(a for a, sick in areas if sick) / max(1e-6, sum(a for a, _ in areas)), 1)
    else:
        affected = cv2.countNonZero(cv2.bitwise_or(yellow_mask, spot_mask))
        stressed_pct = round(min(100.0, 100.0 * affected / foliage_area), 1)

    possibilities: list[dict[str, Any]] = []
    if pest_boxes:
        pest = pest_boxes[0]["label"]
        possibilities.append(
            {
                "title": f"Possible pest: {pest}",
                "likelihood": f"{round(confidence * 100)}% AI match",
                "explanation": f"The pest model sees insects that look like {pest}. It can mix up similar species, so check them by eye.",
                "next_steps": [
                    "Look at stems, leaf joints and the underside of leaves, also on neighbouring plants.",
                    "Keep heavily infested plants or cuttings away from healthy ones.",
                    "Show the insect to a local agronomist before spraying anything.",
                ],
            }
        )
    elif not certain:
        possibilities.append(
            {
                "title": f"{detected_plant} — {detected_condition}" if guess else "Not sure what this is",
                "likelihood": f"{round(confidence * 100)}% AI match, not confirmed" if guess else "No clear match",
                "explanation": "The AI models do not agree or do not know this plant well enough. Take this as a guess, not as a result.",
                "next_steps": [
                    "Photograph one leaf in daylight, close enough to fill most of the picture.",
                    "Check the stem and the underside of the leaves for insects; this tool does not recognise most pests.",
                    "Show the plant to a local agronomist if you see spots, wilting or insects.",
                ],
            }
        )
    elif is_healthy:
        possibilities.append(
            {
                "title": f"{detected_plant} — Healthy Foliage",
                "likelihood": f"{round(confidence * 100)}% AI match",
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
                "likelihood": f"{round(confidence * 100)}% AI match",
                "explanation": f"AI automatically identified this crop as {detected_plant} showing visual patterns consistent with {detected_condition}. Highlighted boxes mark the affected leaf regions.",
                "next_steps": [
                    "Inspect 8–10 neighboring plants in the same area to see how widely symptoms have spread.",
                    "Check leaf undersides and avoid late-evening overhead watering.",
                    "Confirm physically with a local agronomist before applying any treatment.",
                ],
            }
        )
        if len(top_predictions) > 1 and top_predictions[1]["confidence"] >= 0.08:
            alt = top_predictions[1]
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
    for stem in ("plant", "best"):
        if _get_yolo_model(stem) is not None:
            active_models.append(f"YOLO11-{stem}.pt")

    return {
        "width": orig_w,
        "height": orig_h,
        "quality_passed": quality_ok,
        "sharpness_score": round(sharpness, 1),
        "foliage_detected": foliage_detected,
        "plant_detected": True,
        "certain": certain,
        "stressed_area_pct": stressed_pct,
        "detection_count": len(detections),
        "detections": detections,
        "pests_detected": sorted({b["label"] for b in pest_boxes}),
        "crop_name": detected_plant,
        "detected_condition": detected_condition,
        "is_healthy": is_healthy,
        "ai_confidence": confidence,
        "ai_model": " + ".join(active_models),
        "top_predictions": top_predictions,
        "possibilities": possibilities,
        "disclaimer": DISCLAIMER,
    }
