# IOTREX — Testing & Real-Farm Validation Plan

## 1. Automated Test Pyramid (Part 33)
1. **Unit Tests (Vitest / Pytest):**
   - Geodesic area calculations (`m²` ↔ acres/hectares) & unit conversions.
   - Crop cycle date & stage calculations.
   - Financial calculations (`Revenue = Qty Sold × Price`, `Profit = Revenue − Recorded Expenses`, `Yield/Acre`, anti-double-counting with linked activities & multi-sale harvests).
   - Risk rules (Rules A–E) & missing-data confidence downgrade.
   - `DataFreshness` status resolver & alert deduplication fingerprints.
2. **Geospatial Tests (PostGIS + Turf):**
   - Valid closed polygons, minimum vertices, self-intersection rejection, zero-area rejection.
   - Boundary versioning without breaking historical polygons.
   - Section split/merge & anomaly clipping (`ST_Intersection`) + area accuracy.
3. **Integration Tests:**
   - Supabase Auth & cross-tenant RLS isolation (User A vs User B).
   - Private storage signed URLs & upload validation.
   - Open-Meteo adapter & caching/failure fallback.
   - CDSE STAC adapter & farm-level SCL cloud rejection.
   - Async job queue lifecycle (`queued → completed / failed / retrying`) & idempotent result reuse.
4. **22-Step End-to-End Farmer Workflow (Playwright):**
   Register → Create Farm → Draw Boundary → Create 5 Sections → Assign Crops → Upload & Verify Soil Report → Fetch Weather → Search Satellite → Upload Drone Image → Run AI Job → Generate & Map Anomaly → Create Alert → Notify Farmer → Record Mobile Inspection → Upload Close-Up Photo → Run Crop Doctor → Save Findings → Verify Farm History → Record Expenses → Record Harvest & Sale → Generate Analytics & Export.
5. **UI, Responsive & Accessibility Tests:**
   - Desktop, Laptop, Tablet, Mobile viewports; keyboard navigation; reduced-motion; Loading, Empty, Error, and all 16 Uncertainty states.

---

## 2. Real-Farm & AI Validation Criteria (Part 32)
- **Independent Model Validation:** Classification (Precision/Recall/F1/Confusion Matrix + Unknown-class behaviour), Segmentation (IoU/Dice), Anomaly (Precision/Recall/False-alert rate), OCR (Numeric & Unit accuracy), Geospatial (Polygon IoU & alignment error).
- **False-Alert Monitoring:** Track alert reason, model version, farmer inspection outcome (`problem_found` vs `no_problem_found`), and expert confirmation to tune thresholds and preserve farmer trust.
- **Real-Farm Scenarios:** Small (<1 acre) vs large farms, multiple crops/stages, Scenario A (no field sensors) vs Scenario B (with field sensors), cloudy satellite scenes, ungeoreferenced drone photos, blurry phone photos, and offline field inspection sync.
