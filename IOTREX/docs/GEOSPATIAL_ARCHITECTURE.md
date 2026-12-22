# IOTREX — Geospatial Architecture & Geographical Anomaly Engine

## 1. Core Mapping Stack
- **Client Map Engine:** MapLibre GL JS (WebGL vector + raster tiles, GeoJSON overlays, clustering, viewport loading).
- **Spatial Database:** PostgreSQL + PostGIS (`EPSG:4326` canonical storage, `ST_Area(geom::geography)` geodesic area in m² -> converted to acres/hectares).
- **Client Validation:** `@turf/turf` for immediate pre-save checks; authoritative validation in PostGIS (`ST_IsValid`, `ST_IsSimple`, `ST_Area > 0`, minimum 3 distinct vertices, closed ring, no self-intersection).

---

## 2. Farm Boundaries & Virtual Sections
- **Boundary Versioning:** Updating a farm boundary closes `valid_to` on the previous `farm_boundary_versions` row and creates a new version so historical anomalies remain spatially accurate.
- **Virtual Sections:** Logical agricultural zones (not physical fences). Support draw, rename, colour, split, merge, delete (soft), crop assignment, and historical version viewer.
- **Spatial Relationships (PostGIS Queries):**
  - Containment: `ST_Within` / `ST_Intersection` (sections inside farm, anomalies clipped to farm).
  - Association: Anomaly-to-section intersection, soil-sample-to-section point-in-polygon, sensor-to-section via `sensor_location_history` (never permanently hard-bound to one section ID).

---

## 3. Map Workspace Modes & 16 Layers (Part 5 & Addendum §42)
- **6 Workspace Modes:** `Explore`, `Draw`, `Edit`, `Measure` (distance/perimeter/area), `Analyse` (date swipe / side-by-side / opacity compare), `Inspect` (click anomaly → *Investigate with IO Crop Doctor*).
- **16 Managed Layers** (enabled only when data exists, each with its own thematic legend showing units, range, no-data, date, and source):
  1. Standard basemap
  2. Satellite basemap
  3. Farm boundary
  4. Virtual sections
  5. Crop distribution
  6. Satellite observation (true-colour)
  7. NDVI (10m)
  8. NDRE (20m)
  9. Drone imagery
  10. AI segmentation mask
  11. Anomaly polygons
  12. Alert markers (clustered)
  13. Sensor locations (optional field sensor)
  14. Soil sample points
  15. Irrigation infrastructure
  16. Historical observations

---

## 4. Geographical Anomaly Engine & Five Area States
1. Load georeferenced raster/mask + farm boundary → extract connected components → polygonise → transform to `EPSG:4326` → clip to farm → intersect sections → compute geodesic affected area → persist in PostGIS.
2. **Ungeoreferenced Images:** Analyse pixels, but **never invent coordinates** — show `"Image analysis available — geographical location not verified."`
3. **Five Mandatory Area States:**
   - **GREEN** — Healthy-looking (valid recent evidence, no significant anomaly)
   - **YELLOW** — Monitor (minor deviation)
   - **ORANGE** — Inspect soon (meaningful anomaly)
   - **RED** — Priority inspection (significant anomaly)
   - **GREY** — Insufficient information (missing, stale, cloudy, or poor-quality data — **never defaults to GREEN**)
4. **Alert Deduplication:** Check unresolved alerts for spatial overlap (`ST_Intersects` / IoU), same issue category, and time window before creating a new alert.
