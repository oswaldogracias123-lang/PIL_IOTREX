"""Phase 8 — IO Sentinel Satellite Pipeline (CDSE STAC v1 + SCL Cloud Mask + NDVI/NDRE).

Queries the official Copernicus Data Space Ecosystem (CDSE) STAC v1 API for
Sentinel-2 L2A observations intersecting a farm GeoJSON polygon.
Never presents satellite imagery as live video; marks cloudy or missing areas GREY.
"""

from __future__ import annotations

from typing import Any

import httpx
import numpy as np

CDSE_STAC_SEARCH_URL = "https://catalogue.dataspace.copernicus.eu/stac/search"
SENTINEL2_L2A_COLLECTION = "sentinel-2-l2a"

# Official ESA Sentinel-2 L2A Scene Classification Layer (SCL) cloud/invalid classes
SCL_INVALID_CLASSES = {0, 1, 2, 3, 8, 9, 10, 11}


def compute_ndvi(nir_b08: np.ndarray, red_b04: np.ndarray, scl: np.ndarray | None = None) -> dict[str, Any]:
    """Compute Sentinel-2 NDVI = (B08 - B04) / (B08 + B04) with optional SCL cloud masking."""
    nir = nir_b08.astype(np.float64)
    red = red_b04.astype(np.float64)
    denom = nir + red
    valid = denom > 0

    if scl is not None:
        valid = valid & (~np.isin(scl, list(SCL_INVALID_CLASSES)))

    total_pixels = int(nir.size)
    valid_pixels = int(np.count_nonzero(valid))
    coverage_pct = round((valid_pixels / total_pixels) * 100.0, 2) if total_pixels else 0.0

    if valid_pixels == 0:
        return {
            "mean_ndvi": None,
            "min_ndvi": None,
            "max_ndvi": None,
            "valid_coverage_pct": 0.0,
            "area_state": "GREY",
            "uncertainty_code": "CLOUD_OCCLUSION",
        }

    ndvi_vals = (nir[valid] - red[valid]) / denom[valid]
    ndvi_vals = np.clip(ndvi_vals, -1.0, 1.0)
    return {
        "mean_ndvi": round(float(np.mean(ndvi_vals)), 4),
        "min_ndvi": round(float(np.min(ndvi_vals)), 4),
        "max_ndvi": round(float(np.max(ndvi_vals)), 4),
        "valid_coverage_pct": coverage_pct,
        "area_state": "GREY" if coverage_pct < 30.0 else None,
        "uncertainty_code": "INSUFFICIENT_OBSERVATION_COVERAGE" if coverage_pct < 30.0 else None,
    }


def compute_ndre(nir_b08: np.ndarray, red_edge_b05: np.ndarray, scl: np.ndarray | None = None) -> dict[str, Any]:
    """Compute Sentinel-2 NDRE = (B08 - B05) / (B08 + B05) with optional SCL cloud masking."""
    nir = nir_b08.astype(np.float64)
    re = red_edge_b05.astype(np.float64)
    denom = nir + re
    valid = denom > 0
    if scl is not None:
        valid = valid & (~np.isin(scl, list(SCL_INVALID_CLASSES)))

    if int(np.count_nonzero(valid)) == 0:
        return {"mean_ndre": None, "uncertainty_code": "CLOUD_OCCLUSION"}

    ndre_vals = np.clip((nir[valid] - re[valid]) / denom[valid], -1.0, 1.0)
    return {"mean_ndre": round(float(np.mean(ndre_vals)), 4), "uncertainty_code": None}


async def search_sentinel2_stac(
    geometry: dict[str, Any],
    start_date: str,
    end_date: str,
    max_cloud_cover: float = 35.0,
    limit: int = 10,
) -> dict[str, Any]:
    """Search Copernicus Data Space Ecosystem STAC v1 for Sentinel-2 L2A scenes."""
    payload = {
        "collections": [SENTINEL2_L2A_COLLECTION],
        "intersects": geometry,
        "datetime": f"{start_date}T00:00:00Z/{end_date}T23:59:59Z",
        "limit": limit,
        "query": {"eo:cloud_cover": {"lte": max_cloud_cover}},
    }

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(CDSE_STAC_SEARCH_URL, json=payload)
        resp.raise_for_status()
        data = resp.json()

    features = data.get("features", [])
    scenes = []
    for feat in features:
        props = feat.get("properties", {})
        cloud_pct = props.get("eo:cloud_cover")
        scenes.append(
            {
                "scene_id": feat.get("id"),
                "observed_at": props.get("datetime"),
                "cloud_cover_pct": cloud_pct,
                "platform": props.get("platform", "sentinel-2"),
                "freshness_label": "Observed (not live video)",
                "usable": cloud_pct is not None and float(cloud_pct) <= max_cloud_cover,
            }
        )

    return {
        "source_type": "copernicus_cdse_stac_v1",
        "collection": SENTINEL2_L2A_COLLECTION,
        "classification": "REAL",
        "scene_count": len(scenes),
        "scenes": scenes,
        "uncertainty_code": None if scenes else "NO_RECENT_SATELLITE_PASS",
    }
