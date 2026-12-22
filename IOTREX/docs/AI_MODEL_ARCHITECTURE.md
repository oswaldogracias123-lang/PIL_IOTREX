# IOTREX — AI Model Architecture, Evidence Provenance & MLOps

## 1. Specialised 12-Model Architecture (Part 7)
No single general-purpose model handles all tasks. Each model is versioned in `ai_model_registry` with explicit input/output schemas, dataset versions, evaluation metrics, and limitations.

| # | Model | Architecture (Initial → Advanced) | Primary Task | Strict Guardrail |
|---|---|---|---|---|
| 01 | Vegetation Segmentation | U-Net (RGB) → Multispectral U-Net | Separate vegetation vs soil; compute `Vegetation Coverage %` | Compare only comparable capture conditions |
| 02 | Crop Anomaly Detection | Statistical Deviation / Isolation Forest / Rules → Autoencoder | Detect abnormal zones from veg coverage, NDVI/NDRE, colour, texture, history | Anomaly != confirmed disease |
| 03 | Plant Detection & Counting | YOLO Detect/Seg (Future) | Individual plants, missing positions, density | Never run on 10m satellite imagery |
| 04 | Vegetation Stress Classifier | Crop-specific CNN | Healthy-looking / Moderate deviation / Potential stress / Severe anomaly / Unknown | Not a confirmed disease |
| 05 | Image Quality Gate | Blur/Exposure stats + CNN | Reject blur, poor exposure, heavy shadow, occlusion, corruption | Stops pipeline & requests retake |
| 06 | Crop Classification | EfficientNet / ResNet / MobileNet / ViT | Identify crop within trained classes + `Unknown` / `Other` | Never force unsupported crops |
| 07 | Symptom Segmentation | U-Net / Instance Seg | Segment leaf spots, lesions, holes, discolouration, edge damage | Visual mask + area % |
| 08 | Disease Classification | EfficientNet / ResNet / ViT | Multi-candidate calibrated disease ranking | Confidence != real-world probability; abstain when weak |
| 09 | Pest Detection | YOLO | Detect trained pest/damage classes only | Never claim universal pest detection |
| 10 | Nutrient-Stress Investigation | Visual clues + Soil/Stage context | Supporting evidence only | Yellow leaf alone != proven deficiency |
| 11 | Structured Risk Prediction | Transparent Rules → XGBoost / LightGBM / Temporal | Water stress, waterlogging, veg change, nutrient stress, irrigation disruption | Never claim guaranteed crop-loss probability |
| 12 | Soil Document Extraction | PaddleOCR + Layout Parser + Unit Normaliser | Extract NPK, pH, EC, OC, micronutrients | **Human verification mandatory** before saving as confirmed lab data |

---

## 2. Evidence Provenance & Traceability Hierarchy (Addendum §39)
Every finding separates 7 explicit tiers (never collapsed into one ambiguous AI output):
1. **Raw Evidence** (original satellite scene, drone image, photo, soil PDF, sensor reading)
2. **Processed Evidence** (cloud-masked NDVI raster, U-Net mask, OCR raw tokens)
3. **Model Prediction** (model ID, version, raw scores, uncertainty flag)
4. **Contextual Interpretation** (crop stage, weather, soil, history cross-check)
5. **Risk Assessment** (rule/model version + missing data flags)
6. **Farmer Confirmation** (field inspection notes, photos, outcome)
7. **Expert Confirmation** (agronomist verdict)

---

## 3. AI Decision Explanation Engine (Addendum §44)
Every anomaly or risk renders 6 structured fields generated strictly from stored evidence:
1. **What was observed?** (e.g., *Vegetation coverage declined 14% vs 15 days prior*)
2. **Where was it observed?** (Farm + Section + Polygon ID)
3. **When was it observed?** (Exact acquisition/capture timestamp + DataFreshness)
4. **What evidence supports it?** (Linked rasters, masks, metrics, rules)
5. **What is uncertain / missing?** (e.g., *Cause unknown; no close-up photo; soil report > 180 days old*)
6. **What should the farmer do?** (Physical inspection guidance + *Investigate with IO Crop Doctor*)

LLMs may only improve readability of the structured evidence object — never invent measurements, diagnoses, or prescriptions.

---

## 4. Datasets, Splitting & MLOps (Part 8)
- **Datasets:** Combine PlantDoc + real field/drone/ground datasets + expert-validated farm samples (never controlled lab images alone).
- **Leakage-Free Splitting:** Split strictly by **farm / geographic location / capture flight session** (never random frame split of near-duplicate drone tiles).
- **Retraining Governance:** Farmer feedback is logged for monitoring; **only expert-confirmed or independently verified records** enter trusted training sets.
