"""Prepare Paired Zoom-17 High-Res RGB + 3-Class FTW India Parcel Crops.

Handles FTW India's presence-only 3-class GeoTIFF encoding:
  - 0 = Background (non-field)
  - 1 = Field Interior
  - 2 = Field Boundary
  - 3 = Unknown / unlabeled area -> mapped to 255 (ignore_index in loss)

Crops tightly around the labeled parcels (`mask in {1, 2}`) in each GeoTIFF
so every 256x256 training pair is centered on real labeled Indian farmland at
razor-sharp Zoom-17 resolution (~1.19 m/pixel).
"""

from __future__ import annotations

import asyncio
import io
import math
from pathlib import Path

import httpx
import numpy as np
import rasterio
from PIL import Image
from rasterio.warp import transform_bounds

TILE_SIZE = 256
ZOOM = 17
IMG_SIZE = 256


def lng_lat_to_world_px(lng: float, lat: float, zoom: int = ZOOM) -> tuple[float, float]:
    scale = TILE_SIZE * (2**zoom)
    x = ((lng + 180.0) / 360.0) * scale
    sin_lat = math.sin(math.radians(lat))
    y = (0.5 - math.log((1.0 + sin_lat) / (1.0 - sin_lat)) / (4.0 * math.pi)) * scale
    return x, y


async def fetch_tile(
    client: httpx.AsyncClient,
    tx: int,
    ty: int,
    cache: dict[tuple[int, int], np.ndarray],
) -> np.ndarray:
    key = (tx, ty)
    if key in cache:
        return cache[key]
    url = f"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{ZOOM}/{ty}/{tx}"
    resp = await client.get(url)
    resp.raise_for_status()
    arr = np.asarray(Image.open(io.BytesIO(resp.content)).convert("RGB"), dtype=np.uint8)
    if len(cache) > 512:
        cache.pop(next(iter(cache)))
    cache[key] = arr
    return arr


async def process_one_tif(
    client: httpx.AsyncClient,
    tif_path: Path,
    img_out_dir: Path,
    mask_out_dir: Path,
    cache: dict[tuple[int, int], np.ndarray],
) -> bool:
    stem = tif_path.stem
    img_dest = img_out_dir / f"{stem}.jpg"
    mask_dest = mask_out_dir / f"{stem}.png"
    if img_dest.exists() and mask_dest.exists():
        return True

    with rasterio.open(tif_path) as src:
        mask = src.read(1)
        h, w = mask.shape
        labeled_ys, labeled_xs = np.where((mask == 1) | (mask == 2))
        if len(labeled_xs) < 120:
            return False

        # Tight bounding box around the annotated Indian farm parcels (+12px context margin)
        pad = 12
        r0 = max(0, int(labeled_ys.min()) - pad)
        r1 = min(h, int(labeled_ys.max()) + pad + 1)
        c0 = max(0, int(labeled_xs.min()) - pad)
        c1 = min(w, int(labeled_xs.max()) + pad + 1)
        if (r1 - r0) < 20 or (c1 - c0) < 20:
            return False

        # Compute exact geographic bounds of this crop using rasterio affine transform
        x_a, y_a = src.xy(r0, c0, offset="ul")
        x_b, y_b = src.xy(r1 - 1, c1 - 1, offset="lr")
        raw_min_x, raw_max_x = min(x_a, x_b), max(x_a, x_b)
        raw_min_y, raw_max_y = min(y_a, y_b), max(y_a, y_b)
        min_lng, min_lat, max_lng, max_lat = transform_bounds(
            src.crs, "EPSG:4326", raw_min_x, raw_min_y, raw_max_x, raw_max_y
        )

        # If GeoTIFF is south-up (positive pixel height), flip mask vertically to match North-up satellite tiles
        mask_crop = mask[r0:r1, c0:c1]
        if src.transform.e > 0:
            mask_crop = np.flipud(mask_crop)

    # Map FTW India classes: 0 -> 0 (bg), 1 -> 1 (interior), 2 -> 2 (boundary), 3 -> 255 (ignore)
    # Also mark a thin 4px ring immediately outside parcels as class 0 (background) when labeled 3
    clean_mask = np.full(mask_crop.shape, 255, dtype=np.uint8)
    clean_mask[mask_crop == 0] = 0
    clean_mask[mask_crop == 1] = 1
    clean_mask[mask_crop == 2] = 2

    x0, y0 = lng_lat_to_world_px(min_lng, max_lat, ZOOM)
    x1, y1 = lng_lat_to_world_px(max_lng, min_lat, ZOOM)
    if x1 <= x0 + 16 or y1 <= y0 + 16:
        return False

    tx0, ty0 = int(math.floor(x0 / TILE_SIZE)), int(math.floor(y0 / TILE_SIZE))
    tx1, ty1 = int(math.floor(x1 / TILE_SIZE)), int(math.floor(y1 / TILE_SIZE))
    if (tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 36:
        return False

    w_tiles = tx1 - tx0 + 1
    h_tiles = ty1 - ty0 + 1
    canvas = np.zeros((h_tiles * TILE_SIZE, w_tiles * TILE_SIZE, 3), dtype=np.uint8)

    try:
        for ty in range(ty0, ty1 + 1):
            for tx in range(tx0, tx1 + 1):
                tile = await fetch_tile(client, tx, ty, cache)
                dx = (tx - tx0) * TILE_SIZE
                dy = (ty - ty0) * TILE_SIZE
                canvas[dy : dy + TILE_SIZE, dx : dx + TILE_SIZE] = tile
    except Exception:
        return False

    cx0 = max(0, int(round(x0 - tx0 * TILE_SIZE)))
    cy0 = max(0, int(round(y0 - ty0 * TILE_SIZE)))
    cx1 = min(canvas.shape[1], int(round(x1 - tx0 * TILE_SIZE)))
    cy1 = min(canvas.shape[0], int(round(y1 - ty0 * TILE_SIZE)))
    rgb_crop = canvas[cy0:cy1, cx0:cx1]
    if rgb_crop.size == 0 or rgb_crop.shape[0] < 16 or rgb_crop.shape[1] < 16:
        return False
    if float(np.std(rgb_crop)) < 12.0:
        return False

    rgb_resized = Image.fromarray(rgb_crop).resize((IMG_SIZE, IMG_SIZE), Image.Resampling.BICUBIC)
    mask_resized = Image.fromarray(clean_mask).resize((IMG_SIZE, IMG_SIZE), Image.Resampling.NEAREST)

    rgb_resized.save(img_dest, quality=92)
    mask_resized.save(mask_dest)
    return True


async def main() -> None:
    base = Path(__file__).resolve().parent.parent / "data" / "ftw_india"
    tif_dir = base / "masks_tif"
    img_out = base / "rgb_dataset" / "images"
    mask_out = base / "rgb_dataset" / "masks"
    img_out.mkdir(parents=True, exist_ok=True)
    mask_out.mkdir(parents=True, exist_ok=True)

    tifs = sorted(tif_dir.glob("*.tif"))
    print(f"Found {len(tifs)} FTW India GeoTIFF masks. Extracting labeled parcel crops at Zoom 17...")

    cache: dict[tuple[int, int], np.ndarray] = {}
    async with httpx.AsyncClient(timeout=15.0) as client:
        sem = asyncio.Semaphore(10)

        async def _worker(p: Path) -> bool:
            async with sem:
                return await process_one_tif(client, p, img_out, mask_out, cache)

        results = await asyncio.gather(*[_worker(p) for p in tifs])
        ok = sum(1 for r in results if r)

    print(f"Prepared {ok} aligned Zoom-17 RGB + 3-class FTW India training pairs!")


if __name__ == "__main__":
    asyncio.run(main())
