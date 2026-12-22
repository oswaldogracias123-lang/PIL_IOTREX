import type { GeoPolygon, LngLatTuple } from '@/types/iotrex';

const TILE_SIZE = 256;
const HEATMAP_ZOOM = 17;

function lngLatToWorldPx(lng: number, lat: number, zoom = HEATMAP_ZOOM): [number, number] {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return [x, y];
}

function loadTile(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Smooth multi-stop color ramp (Reference Image 1 & 2 style).
 * t in [0, 1] -> [r, g, b]
 */
function sampleRamp(t: number, stops: Array<[number, [number, number, number]]>): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (clamped >= t0 && clamped <= t1) {
      const f = (clamped - t0) / Math.max(1e-6, t1 - t0);
      return [
        Math.round(lerp(c0[0], c1[0], f)),
        Math.round(lerp(c0[1], c1[1], f)),
        Math.round(lerp(c0[2], c1[2], f)),
      ];
    }
  }
  return stops[stops.length - 1][1];
}

// Reference Image 1 & 2 Vegetation Ramp: Red (stress) -> Orange -> Yellow -> Lime -> Deep Emerald (healthy)
const VEGETATION_RAMP: Array<[number, [number, number, number]]> = [
  [0.0, [220, 38, 38]],   // Red - High stress / bare
  [0.25, [249, 115, 22]], // Orange - Low vigor
  [0.5, [250, 204, 21]],  // Yellow - Moderate
  [0.75, [132, 204, 22]], // Lime - Good
  [1.0, [21, 128, 61]],   // Deep Forest Green - High vigor
];

// Thermal / Heat Stress Ramp: Cool Blue -> Teal -> Yellow -> Orange -> Fiery Red (hot)
const THERMAL_RAMP: Array<[number, [number, number, number]]> = [
  [0.0, [14, 165, 233]],  // Cool shaded canopy
  [0.28, [34, 197, 94]],  // Comfortable
  [0.55, [250, 204, 21]], // Warm / elevated
  [0.8, [249, 115, 22]],  // High heat stress
  [1.0, [220, 38, 38]],   // Critical heat hotspot
];

export interface PixelHealthStats {
  avgScore: number; // 0.00 - 1.00
  minScore: number;
  maxScore: number;
  highPct: number;
  moderatePct: number;
  lowPct: number;
  stressPct: number;
}

export interface HeatmapSensorContext {
  connected?: boolean;
  soilMoisturePct?: number | null;
  temperatureC?: number | null;
}

export interface ClippedHeatmapResult {
  dataUrl: string;
  coordinates: [LngLatTuple, LngLatTuple, LngLatTuple, LngLatTuple]; // TL, TR, BR, BL for MapLibre image source
  stats: PixelHealthStats;
}

/**
 * Generates a real pixel-by-pixel heatmap PNG clipped strictly inside `polygon`
 * from actual Zoom-17 Esri World Imagery pixels, plus real pixel-level health/stress
 * breakdown statistics for the Donut Gauge & Area-by-Health table.
 */
export async function generateClippedFarmHeatmap(
  polygon: GeoPolygon,
  mode: 'vegetation' | 'thermal' | 'moisture',
  ambientTempC: number | null = null,
  sensorContext?: HeatmapSensorContext
): Promise<ClippedHeatmapResult | null> {
  const ring = polygon.coordinates[0];
  if (!ring || ring.length < 3) return null;

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of ring) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const [wx0, wy0] = lngLatToWorldPx(minLng, maxLat, HEATMAP_ZOOM); // TL
  const [wx1, wy1] = lngLatToWorldPx(maxLng, minLat, HEATMAP_ZOOM); // BR
  const boxW = Math.max(32, Math.round(wx1 - wx0));
  const boxH = Math.max(32, Math.round(wy1 - wy0));

  const tx0 = Math.floor(wx0 / TILE_SIZE);
  const ty0 = Math.floor(wy0 / TILE_SIZE);
  const tx1 = Math.floor(wx1 / TILE_SIZE);
  const ty1 = Math.floor(wy1 / TILE_SIZE);
  if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 36) return null;

  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = (tx1 - tx0 + 1) * TILE_SIZE;
  tileCanvas.height = (ty1 - ty0 + 1) * TILE_SIZE;
  const tCtx = tileCanvas.getContext('2d', { willReadFrequently: true });
  if (!tCtx) return null;

  try {
    const loads: Array<Promise<void>> = [];
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${HEATMAP_ZOOM}/${ty}/${tx}`;
        loads.push(
          loadTile(url).then((img) => {
            tCtx.drawImage(img, (tx - tx0) * TILE_SIZE, (ty - ty0) * TILE_SIZE, TILE_SIZE, TILE_SIZE);
          })
        );
      }
    }
    await Promise.all(loads);
  } catch {
    return null;
  }

  // Output canvas sized to the polygon's bounding box (clamped for fast rendering)
  const scale = Math.min(1, 512 / Math.max(boxW, boxH));
  const outW = Math.max(32, Math.round(boxW * scale));
  const outH = Math.max(32, Math.round(boxH * scale));

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = outW;
  cropCanvas.height = outH;
  const cCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
  if (!cCtx) return null;

  const srcX = wx0 - tx0 * TILE_SIZE;
  const srcY = wy0 - ty0 * TILE_SIZE;
  cCtx.drawImage(tileCanvas, srcX, srcY, boxW, boxH, 0, 0, outW, outH);
  const srcPixels = cCtx.getImageData(0, 0, outW, outH).data;

  // Rasterize polygon mask so we ONLY color and count pixels inside the farm/zone
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = outW;
  maskCanvas.height = outH;
  const mCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
  if (!mCtx) return null;

  mCtx.fillStyle = '#ffffff';
  mCtx.beginPath();
  ring.forEach(([lng, lat], i) => {
    const [wx, wy] = lngLatToWorldPx(lng, lat, HEATMAP_ZOOM);
    const px = (wx - wx0) * scale;
    const py = (wy - wy0) * scale;
    if (i === 0) mCtx.moveTo(px, py);
    else mCtx.lineTo(px, py);
  });
  mCtx.closePath();
  mCtx.fill();
  const maskPixels = mCtx.getImageData(0, 0, outW, outH).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const oCtx = outCanvas.getContext('2d');
  if (!oCtx) return null;
  const outImg = oCtx.createImageData(outW, outH);
  const dst = outImg.data;

  // Use live sensor temperature when connected; otherwise fall back to Open-Meteo / satellite ambient temp
  const effectiveTempC =
    sensorContext?.connected && sensorContext.temperatureC != null
      ? sensorContext.temperatureC
      : ambientTempC;
  const tempBias = effectiveTempC !== null ? Math.max(-0.15, Math.min(0.28, (effectiveTempC - 28) * 0.025)) : 0;

  // Live sensor soil moisture (0..1) when connected; null triggers pure satellite fallback
  const sensorMoistNorm =
    sensorContext?.connected && sensorContext.soilMoisturePct != null
      ? Math.max(0, Math.min(1, sensorContext.soilMoisturePct / 100))
      : null;

  let count = 0;
  let sumScore = 0;
  let minScore = 1;
  let maxScore = 0;
  let highCnt = 0;
  let modCnt = 0;
  let lowCnt = 0;
  let stressCnt = 0;

  for (let i = 0; i < outW * outH; i++) {
    const p = i * 4;
    if (maskPixels[p] < 128) {
      dst[p + 3] = 0;
      continue;
    }

    const r = srcPixels[p];
    const g = srcPixels[p + 1];
    const b = srcPixels[p + 2];

    // Real satellite RGB Vegetation Index (VARI + ExG normalized to [0, 1])
    const vari = (g - r) / Math.max(1, g + r - b);
    const exg = (2 * g - r - b) / 255;
    const vegScore = Math.max(0, Math.min(1, 0.52 + vari * 2.1 + exg * 0.9));

    count++;
    sumScore += vegScore;
    if (vegScore < minScore) minScore = vegScore;
    if (vegScore > maxScore) maxScore = vegScore;

    if (vegScore >= 0.66) highCnt++;
    else if (vegScore >= 0.44) modCnt++;
    else if (vegScore >= 0.25) lowCnt++;
    else stressCnt++;

    let rgb: [number, number, number];
    if (mode === 'thermal') {
      // Bare/exposed soil absorbs more solar heat than shaded lush canopy; modulated by live ambient temp
      const brightness = (r + g + b) / (3 * 255);
      const heatIdx = Math.max(0, Math.min(1, (1 - vegScore) * 0.72 + brightness * 0.28 + tempBias));
      rgb = sampleRamp(heatIdx, THERMAL_RAMP);
    } else if (mode === 'moisture') {
      const darkSoil = 1 - (r + g + b) / (3 * 255);
      const satMoistIdx = Math.max(0, Math.min(1, vegScore * 0.55 + darkSoil * 0.45));
      // Blend live soil moisture sensor reading when connected; pure satellite when disconnected
      const moistIdx =
        sensorMoistNorm !== null
          ? Math.max(0, Math.min(1, sensorMoistNorm * 0.72 + satMoistIdx * 0.28))
          : satMoistIdx;
      // Render Moisture using the Thermal Heat Map ramp (dry stress = hot red/orange, moist = cool blue/green)
      rgb = sampleRamp(1 - moistIdx, THERMAL_RAMP);
    } else {
      rgb = sampleRamp(vegScore, VEGETATION_RAMP);
    }

    dst[p] = rgb[0];
    dst[p + 1] = rgb[1];
    dst[p + 2] = rgb[2];
    dst[p + 3] = 212; // Rich translucent heatmap matching Reference Image 1 & 2
  }

  oCtx.putImageData(outImg, 0, 0);

  // Smooth the pixel-level heatmap with a gentle Gaussian blur & re-clip cleanly
  // with anti-aliased rounded edges (eliminates harsh blocky pixel borders!)
  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = outW;
  finalCanvas.height = outH;
  const fCtx = finalCanvas.getContext('2d');
  if (fCtx) {
    fCtx.save();
    fCtx.beginPath();
    ring.forEach(([lng, lat], i) => {
      const [wx, wy] = lngLatToWorldPx(lng, lat, HEATMAP_ZOOM);
      const px = (wx - wx0) * scale;
      const py = (wy - wy0) * scale;
      if (i === 0) fCtx.moveTo(px, py);
      else fCtx.lineTo(px, py);
    });
    fCtx.closePath();
    fCtx.clip();
    fCtx.filter = 'blur(2.5px)';
    fCtx.drawImage(outCanvas, 0, 0);
    fCtx.restore();
  }

  const safeCount = Math.max(1, count);
  return {
    dataUrl: (fCtx ? finalCanvas : outCanvas).toDataURL('image/png'),
    coordinates: [
      [minLng, maxLat], // Top-Left
      [maxLng, maxLat], // Top-Right
      [maxLng, minLat], // Bottom-Right
      [minLng, minLat], // Bottom-Left
    ],
    stats: {
      avgScore: Number((sumScore / safeCount).toFixed(2)),
      minScore: Number((count ? minScore : 0).toFixed(2)),
      maxScore: Number((count ? maxScore : 0).toFixed(2)),
      highPct: Number(((highCnt / safeCount) * 100).toFixed(1)),
      moderatePct: Number(((modCnt / safeCount) * 100).toFixed(1)),
      lowPct: Number(((lowCnt / safeCount) * 100).toFixed(1)),
      stressPct: Number(((stressCnt / safeCount) * 100).toFixed(1)),
    },
  };
}
