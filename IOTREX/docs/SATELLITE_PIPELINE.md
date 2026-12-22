# IOTREX — Satellite Pipeline (IO Sentinel)

## 1. Provider Adapter Architecture
Decoupled behind a `SatelliteProviderAdapter` interface so IOTREX is never locked to one vendor:
- **Primary:** Copernicus Data Space Ecosystem (CDSE) STAC v1 API (`https://documentation.dataspace.copernicus.eu/APIs/STAC.html`) — Sentinel-2 L2A.
- **Secondary / Optional:** Google Earth Engine (`COPERNICUS/S2_SR_HARMONIZED`), Sentinel Hub Processing API.

---

## 2. Catalogue Search & Deduplication
1. Load latest valid farm boundary (`farm_boundaries`) and bounding box from PostGIS.
2. Query STAC v1 with `intersects` (AOI GeoJSON), `datetime` window, `collections: ["sentinel-2-l2a"]`, and initial `eo:cloud_cover` pre-filter.
3. Deduplicate against `satellite_observations(farm_id, provider_id, item_id)` — never reprocess already-processed scenes unless `processing_version` changes.
4. Persist observation metadata first; queue eligible items asynchronously.

---

## 3. Farm-Level Cloud, Shadow & Quality Masking
- **Never trust scene-level cloud cover alone:** A 5% cloudy Sentinel-2 tile can still be 100% cloudy directly over a 2-acre farm.
- Use Sentinel-2 **Scene Classification Layer (`SCL`)** clipped to the exact farm polygon to compute:
  - `valid_pixel_pct`
  - `farm_cloud_pct`
  - `shadow_pct`
  - `nodata_pct`
  - `usable_area_pct`
- If `usable_area_pct` falls below threshold, mark the observation `cloudy / insufficient` and render the section as **GREY (Insufficient Information)** — never GREEN.

---

## 4. Vegetation Indices & Resolution Honesty
- **NDVI (10 m resolution):** `(B8 - B4) / (B8 + B4)`
- **NDRE (20 m resolution):** `(B8A - B5) / (B8A + B5)`
- **Future Extensible Indices:** EVI, SAVI, GNDVI, NDMI (added only when validated).
- **Resampling Transparency:** Document grid alignment explicitly; never imply 20 m NDRE has 10 m spatial detail.
- **RGB Drone Rule:** Ordinary RGB uploads **never** generate NDVI or NDRE.

---

## 5. Physical Limitations & Scientific Guardrails
- Nominal Sentinel-2 revisit is ~5 days; actual usable frequency depends on cloud cover. Never label satellite imagery as "Live".
- One 10 m pixel ≈ 100 m². A 1-acre farm (~4,047 m²) has ~40 nominal pixels before boundary clipping and cloud masking.
- Therefore:
  - Use IO Sentinel for broad canopy trend monitoring and anomaly screening.
  - Flag small sections with insufficient pixels explicitly (`Satellite pixels insufficient for section-level analysis`).
  - Direct farmers to drone uploads or ground photography (IO Crop Doctor) for plant-level detail.
- Interpret indices with **crop species, variety, growth stage, planting date, harvest activity, season, soil exposure, and quality** — an NDVI drop after harvest or pruning is not a disease.
