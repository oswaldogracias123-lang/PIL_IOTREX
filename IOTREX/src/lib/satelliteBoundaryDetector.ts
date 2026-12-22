import * as turf from '@turf/turf';
import { validateAndMeasurePolygon } from '@/lib/geospatial';
import type { LngLatTuple } from '@/types/iotrex';

const TILE_SIZE = 256;
const DETECT_ZOOM = 17; // ~1.19 m/pixel

function lngLatToWorldPixel(lng: number, lat: number, zoom: number): [number, number] {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return [x, y];
}

function worldPixelToLngLat(x: number, y: number, zoom: number): LngLatTuple {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
}

function loadTileImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load tile: ${url}`));
    img.src = url;
  });
}

function pointToSegmentDist(p: [number, number], a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function rdpSimplify(pts: Array<[number, number]>, epsilon: number): Array<[number, number]> {
  if (pts.length <= 3) return pts;
  let maxDist = 0;
  let index = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i++) {
    const d = pointToSegmentDist(pts[i], pts[0], pts[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > epsilon) {
    const left = rdpSimplify(pts.slice(0, index + 1), epsilon);
    const right = rdpSimplify(pts.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[end]];
}

function traceOuterContour(mask: Uint8Array, width: number, height: number): Array<[number, number]> {
  let startX = -1;
  let startY = -1;
  outer: for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (mask[y * width + x] === 1) {
        startX = x;
        startY = y;
        break outer;
      }
    }
  }
  if (startX === -1) return [];

  const dirs: Array<[number, number]> = [
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
  ];

  const contour: Array<[number, number]> = [[startX, startY]];
  let cx = startX;
  let cy = startY;
  let backDir = 0;
  const maxSteps = width * height;

  for (let step = 0; step < maxSteps; step++) {
    let found = false;
    for (let i = 0; i < 8; i++) {
      const dir = (backDir + i) % 8;
      const nx = cx + dirs[dir][0];
      const ny = cy + dirs[dir][1];
      if (nx >= 0 && nx < width && ny >= 0 && ny < height && mask[ny * width + nx] === 1) {
        cx = nx;
        cy = ny;
        backDir = (dir + 5) % 8;
        if (cx === startX && cy === startY && contour.length > 4) {
          return contour;
        }
        contour.push([cx, cy]);
        found = true;
        break;
      }
    }
    if (!found) break;
  }
  return contour;
}

function runRegionGrow(
  rArr: Float32Array,
  gArr: Float32Array,
  bArr: Float32Array,
  grad: Float32Array,
  size: number,
  seedX: number,
  seedY: number,
  mr: number,
  mg: number,
  mb: number,
  colorTol: number,
  edgeTol: number,
  maxRadius: number,
  maxPixels: number
): { mask: Uint8Array; pixels: number; leaked: boolean } {
  const mask = new Uint8Array(size * size);
  const visited = new Uint8Array(size * size);
  const queue = new Int32Array(size * size);
  let head = 0;
  let tail = 0;

  const startIdx = seedY * size + seedX;
  queue[tail++] = startIdx;
  visited[startIdx] = 1;
  mask[startIdx] = 1;

  let pixels = 0;
  const offsets = [-1, 1, -size, size];

  while (head < tail && pixels < maxPixels) {
    const cur = queue[head++];
    pixels++;

    for (let k = 0; k < 4; k++) {
      const nxt = cur + offsets[k];
      if (visited[nxt]) continue;
      const nx = nxt % size;
      const ny = (nxt - nx) / size;
      if (nx <= 3 || nx >= size - 4 || ny <= 3 || ny >= size - 4) continue;
      if (Math.hypot(nx - seedX, ny - seedY) > maxRadius) continue;

      visited[nxt] = 1;
      const dr = rArr[nxt] - mr;
      const dg = gArr[nxt] - mg;
      const db = bArr[nxt] - mb;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);

      if (dist <= colorTol && grad[nxt] < edgeTol) {
        mask[nxt] = 1;
        queue[tail++] = nxt;
      }
    }
  }

  return { mask, pixels, leaked: pixels >= maxPixels - 10 };
}

function fillHoles(mask: Uint8Array, size: number): Uint8Array {
  const exterior = new Uint8Array(size * size);
  const queue = new Int32Array(size * size);
  let head = 0;
  let tail = 0;

  for (let x = 0; x < size; x++) {
    if (!mask[x]) {
      exterior[x] = 1;
      queue[tail++] = x;
    }
    const bIdx = (size - 1) * size + x;
    if (!mask[bIdx]) {
      exterior[bIdx] = 1;
      queue[tail++] = bIdx;
    }
  }
  for (let y = 1; y < size - 1; y++) {
    const lIdx = y * size;
    if (!mask[lIdx]) {
      exterior[lIdx] = 1;
      queue[tail++] = lIdx;
    }
    const rIdx = y * size + (size - 1);
    if (!mask[rIdx]) {
      exterior[rIdx] = 1;
      queue[tail++] = rIdx;
    }
  }
  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % size;
    const cy = (cur - cx) / size;
    if (cx > 0 && !exterior[cur - 1] && !mask[cur - 1]) {
      exterior[cur - 1] = 1;
      queue[tail++] = cur - 1;
    }
    if (cx < size - 1 && !exterior[cur + 1] && !mask[cur + 1]) {
      exterior[cur + 1] = 1;
      queue[tail++] = cur + 1;
    }
    if (cy > 0 && !exterior[cur - size] && !mask[cur - size]) {
      exterior[cur - size] = 1;
      queue[tail++] = cur - size;
    }
    if (cy < size - 1 && !exterior[cur + size] && !mask[cur + size]) {
      exterior[cur + size] = 1;
      queue[tail++] = cur + size;
    }
  }

  const solid = new Uint8Array(size * size);
  for (let i = 0; i < size * size; i++) {
    solid[i] = exterior[i] ? 0 : 1;
  }
  return solid;
}

/**
 * 36-Ray Radial Edge-Snap CV detector:
 * Casts 36 rays outward from the clicked seed pixel and stops each ray at the
 * strongest field-bund / color-shift boundary, then median-filters and simplifies.
 */
function detectRadialFieldBoundary(
  rArr: Float32Array,
  gArr: Float32Array,
  bArr: Float32Array,
  grad: Float32Array,
  size: number,
  seedX: number,
  seedY: number,
  mr: number,
  mg: number,
  mb: number,
  baseTol: number
): Array<[number, number]> {
  const numRays = 36;
  const minR = 14;
  const maxR = 145;
  const rawRadii: number[] = [];

  for (let i = 0; i < numRays; i++) {
    const angle = (i / numRays) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let bestR = 55;
    let bestScore = -1;
    let stopped = false;

    for (let r = minR; r <= maxR; r += 2) {
      const px = Math.round(seedX + cos * r);
      const py = Math.round(seedY + sin * r);
      if (px <= 4 || px >= size - 5 || py <= 4 || py >= size - 5) {
        bestR = r - 2;
        stopped = true;
        break;
      }
      const idx = py * size + px;
      const colorDist = Math.hypot(rArr[idx] - mr, gArr[idx] - mg, bArr[idx] - mb);
      const edgeScore = grad[idx] * 1.8 + colorDist * 0.85;

      // Hard stop when clearly crossing into a different field / bund / road
      if (colorDist > baseTol * 1.45 || grad[idx] > 28) {
        bestR = r;
        stopped = true;
        break;
      }
      if (edgeScore > bestScore) {
        bestScore = edgeScore;
        bestR = r;
      }
    }
    rawRadii.push(stopped ? bestR : Math.min(bestR, 85));
  }

  // Circular 5-tap median filter to eliminate single-ray noise
  const smoothRadii = rawRadii.map((_, i) => {
    const win = [-2, -1, 0, 1, 2].map((d) => rawRadii[(i + d + numRays) % numRays]).sort((a, b) => a - b);
    return win[2];
  });

  const pts: Array<[number, number]> = smoothRadii.map((r, i) => {
    const angle = (i / numRays) * Math.PI * 2;
    return [Math.round(seedX + Math.cos(angle) * r), Math.round(seedY + Math.sin(angle) * r)];
  });

  let simplified = rdpSimplify([...pts, pts[0]], 6.0);
  if (
    simplified.length > 1 &&
    simplified[0][0] === simplified[simplified.length - 1][0] &&
    simplified[0][1] === simplified[simplified.length - 1][1]
  ) {
    simplified = simplified.slice(0, -1);
  }
  return simplified;
}

/**
 * Fits an oriented 4-corner quadrilateral (PCA-aligned minimum bounding box)
 * to a detected pixel contour so the farm boundary has 4 crisp, straight edges
 * aligned with the actual angle of the agricultural field on the satellite image.
 */
function fitOrientedFourCorners(pts: Array<[number, number]>): Array<[number, number]> {
  if (pts.length < 3) return pts;
  let cx = 0;
  let cy = 0;
  for (const [x, y] of pts) {
    cx += x;
    cy += y;
  }
  cx /= pts.length;
  cy /= pts.length;

  // Principal axis angle via 2D covariance
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const [x, y] of pts) {
    const dx = x - cx;
    const dy = y - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const cos = Math.cos(-theta);
  const sin = Math.sin(-theta);

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;

  for (const [x, y] of pts) {
    const dx = x - cx;
    const dy = y - cy;
    const u = dx * cos - dy * sin;
    const v = dx * sin + dy * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  // Rotate the 4 corners back to image coordinates (clockwise)
  const cosB = Math.cos(theta);
  const sinB = Math.sin(theta);
  const cornersUV: Array<[number, number]> = [
    [minU, minV],
    [maxU, minV],
    [maxU, maxV],
    [minU, maxV],
  ];

  return cornersUV.map(([u, v]) => [
    Math.round(cx + (u * cosB - v * sinB)),
    Math.round(cy + (u * sinB + v * cosB)),
  ]);
}

export interface SubdividedZone {
  index: number;
  name: string;
  colorHex: string;
  points: LngLatTuple[];
  areaAcres: number;
}

const ZONE_PALETTE = [
  '#15803d',
  '#0284c7',
  '#ca8a04',
  '#7c3aed',
  '#ea580c',
  '#0d9488',
  '#be123c',
  '#4f46e5',
  '#65a30d',
  '#0369a1',
  '#b45309',
  '#9333ea',
];

/**
 * Geometrically subdivides ANY confirmed farm polygon into `zoneCount` (1..12)
 * clean, non-overlapping zones clipped strictly inside the farm boundary.
 */
export function subdivideFarmIntoZones(
  farmPoints: LngLatTuple[],
  zoneCount: number
): SubdividedZone[] {
  const n = Math.max(1, Math.min(12, Math.round(zoneCount)));
  const farmCheck = validateAndMeasurePolygon(farmPoints);
  if (!farmCheck.valid || !farmCheck.geometry) return [];

  if (n === 1) {
    return [
      {
        index: 1,
        name: 'Zone 1',
        colorHex: ZONE_PALETTE[0],
        points: farmPoints,
        areaAcres: farmCheck.areaAcres,
      },
    ];
  }

  const farmPoly = turf.polygon(farmCheck.geometry.coordinates);
  const [minLng, minLat, maxLng, maxLat] = turf.bbox(farmPoly);

  // Pick balanced rows x cols grid for n zones (e.g. 4 -> 2x2, 6 -> 2x3, 3 -> 1x3)
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);

  const cellH = (maxLat - minLat) / rows;
  const zones: SubdividedZone[] = [];

  for (let r = 0; r < rows; r++) {
    // Remaining zones in the last row stretch evenly across full width
    const isLastRow = r === rows - 1;
    const colsInThisRow = isLastRow ? n - r * cols : cols;
    const rowCellW = (maxLng - minLng) / Math.max(1, colsInThisRow);

    for (let c = 0; c < colsInThisRow; c++) {
      const x0 = minLng + c * rowCellW;
      const x1 = minLng + (c + 1) * rowCellW;
      const y0 = maxLat - (r + 1) * cellH; // Top-to-bottom numbering (North to South)
      const y1 = maxLat - r * cellH;

      const cellPoly = turf.polygon([
        [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
          [x0, y0],
        ],
      ]);

      try {
        const clipped = turf.intersect(turf.featureCollection([farmPoly, cellPoly]));
        if (!clipped) continue;

        let ring: LngLatTuple[] = [];
        if (clipped.geometry.type === 'Polygon') {
          ring = (clipped.geometry.coordinates[0] as LngLatTuple[]).slice(0, -1);
        } else if (clipped.geometry.type === 'MultiPolygon') {
          // Pick largest polygon piece if concave farm split a cell
          let bestArea = -1;
          for (const polyCoords of clipped.geometry.coordinates) {
            const area = turf.area(turf.polygon(polyCoords));
            if (area > bestArea) {
              bestArea = area;
              ring = (polyCoords[0] as LngLatTuple[]).slice(0, -1);
            }
          }
        }

        if (ring.length >= 3) {
          const zCheck = validateAndMeasurePolygon(ring);
          if (zCheck.valid) {
            const idx = zones.length + 1;
            zones.push({
              index: idx,
              name: `Zone ${idx}`,
              colorHex: ZONE_PALETTE[(idx - 1) % ZONE_PALETTE.length],
              points: ring,
              areaAcres: zCheck.areaAcres,
            });
          }
        }
      } catch {
        // skip degenerate sliver
      }
    }
  }

  return zones.length > 0
    ? zones
    : [
        {
          index: 1,
          name: 'Zone 1',
          colorHex: ZONE_PALETTE[0],
          points: farmPoints,
          areaAcres: farmCheck.areaAcres,
        },
      ];
}

export interface BoundaryDetectionResult {
  detected: boolean;
  points: LngLatTuple[];
  areaAcres: number;
  method: 'satellite_cv_segmentation' | 'radial_edge_snap' | 'manual_fallback';
  message: string;
}

/**
 * Fetches real Zoom-17 Esri World Imagery tiles around (lng, lat) and runs:
 *  1) 5x5 crop-row smoothing + Sobel bund edge detection
 *  2) Multi-scale adaptive seeded region growing (auto-tunes for tight vs textured fields)
 *  3) 36-ray radial edge-snap CV fallback when adjacent fields share similar soil colors
 */
export async function detectFieldBoundaryFromSatellite(
  lng: number,
  lat: number
): Promise<BoundaryDetectionResult> {
  try {
    const [wx, wy] = lngLatToWorldPixel(lng, lat, DETECT_ZOOM);
    const centerTileX = Math.floor(wx / TILE_SIZE);
    const centerTileY = Math.floor(wy / TILE_SIZE);

    const grid = 3; // 768x768 px
    const size = TILE_SIZE * grid;
    const originTileX = centerTileX - 1;
    const originTileY = centerTileY - 1;
    const originWorldX = originTileX * TILE_SIZE;
    const originWorldY = originTileY * TILE_SIZE;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D unavailable');

    const tilePromises: Array<Promise<void>> = [];
    for (let dy = 0; dy < grid; dy++) {
      for (let dx = 0; dx < grid; dx++) {
        const tx = originTileX + dx;
        const ty = originTileY + dy;
        const url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${DETECT_ZOOM}/${ty}/${tx}`;
        tilePromises.push(
          loadTileImage(url).then((img) => {
            ctx.drawImage(img, dx * TILE_SIZE, dy * TILE_SIZE, TILE_SIZE, TILE_SIZE);
          })
        );
      }
    }
    await Promise.all(tilePromises);

    const imgData = ctx.getImageData(0, 0, size, size).data;

    // 1. 5x5 box blur to smooth interior plow lines / crop rows while preserving bund edges
    const rArr = new Float32Array(size * size);
    const gArr = new Float32Array(size * size);
    const bArr = new Float32Array(size * size);
    const lum = new Float32Array(size * size);

    for (let y = 2; y < size - 2; y++) {
      for (let x = 2; x < size - 2; x++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        for (let ky = -2; ky <= 2; ky++) {
          for (let kx = -2; kx <= 2; kx++) {
            const p = ((y + ky) * size + (x + kx)) * 4;
            sr += imgData[p];
            sg += imgData[p + 1];
            sb += imgData[p + 2];
          }
        }
        const idx = y * size + x;
        rArr[idx] = sr / 25;
        gArr[idx] = sg / 25;
        bArr[idx] = sb / 25;
        lum[idx] = 0.299 * rArr[idx] + 0.587 * gArr[idx] + 0.114 * bArr[idx];
      }
    }

    // 2. Sobel edge gradient magnitude
    const grad = new Float32Array(size * size);
    for (let y = 3; y < size - 3; y++) {
      for (let x = 3; x < size - 3; x++) {
        const gx =
          -lum[(y - 1) * size + (x - 1)] +
          lum[(y - 1) * size + (x + 1)] -
          2 * lum[y * size + (x - 1)] +
          2 * lum[y * size + (x + 1)] -
          lum[(y + 1) * size + (x - 1)] +
          lum[(y + 1) * size + (x + 1)];
        const gy =
          -lum[(y - 1) * size + (x - 1)] -
          2 * lum[(y - 1) * size + x] -
          lum[(y - 1) * size + (x + 1)] +
          lum[(y + 1) * size + (x - 1)] +
          2 * lum[(y + 1) * size + x] +
          lum[(y + 1) * size + (x + 1)];
        grad[y * size + x] = Math.hypot(gx, gy) / 4;
      }
    }

    // 3. Seed statistics (9x9 around clicked point)
    const seedX = Math.max(12, Math.min(size - 13, Math.round(wx - originWorldX)));
    const seedY = Math.max(12, Math.min(size - 13, Math.round(wy - originWorldY)));

    let mr = 0;
    let mg = 0;
    let mb = 0;
    let cnt = 0;
    for (let ky = -4; ky <= 4; ky++) {
      for (let kx = -4; kx <= 4; kx++) {
        const idx = (seedY + ky) * size + (seedX + kx);
        mr += rArr[idx];
        mg += gArr[idx];
        mb += bArr[idx];
        cnt++;
      }
    }
    mr /= cnt;
    mg /= cnt;
    mb /= cnt;

    let varSum = 0;
    for (let ky = -4; ky <= 4; ky++) {
      for (let kx = -4; kx <= 4; kx++) {
        const idx = (seedY + ky) * size + (seedX + kx);
        varSum += (rArr[idx] - mr) ** 2 + (gArr[idx] - mg) ** 2 + (bArr[idx] - mb) ** 2;
      }
    }
    const seedStd = Math.sqrt(varSum / (cnt * 3));
    const baseTol = Math.max(18, Math.min(44, seedStd * 2.1 + 16));

    // 4. Multi-scale Adaptive Region Growing (4 calibrated passes from strict to relaxed)
    const attempts: Array<{ cMul: number; eTol: number }> = [
      { cMul: 1.0, eTol: 34 },
      { cMul: 0.72, eTol: 22 },
      { cMul: 1.35, eTol: 48 },
      { cMul: 0.55, eTol: 16 },
    ];

    let chosenMask: Uint8Array | null = null;
    for (const att of attempts) {
      const res = runRegionGrow(
        rArr,
        gArr,
        bArr,
        grad,
        size,
        seedX,
        seedY,
        mr,
        mg,
        mb,
        baseTol * att.cMul,
        att.eTol,
        210,
        52_000
      );
      if (!res.leaked && res.pixels >= 280) {
        chosenMask = res.mask;
        break;
      }
    }

    let simplifiedPixels: Array<[number, number]> = [];
    let method: 'satellite_cv_segmentation' | 'radial_edge_snap' = 'satellite_cv_segmentation';

    if (chosenMask) {
      const solid = fillHoles(chosenMask, size);
      const rawContour = traceOuterContour(solid, size, size);
      if (rawContour.length >= 8) {
        let eps = Math.max(4.5, Math.min(11, rawContour.length * 0.012));
        simplifiedPixels = rdpSimplify([...rawContour, rawContour[0]], eps);
        if (
          simplifiedPixels.length > 1 &&
          simplifiedPixels[0][0] === simplifiedPixels[simplifiedPixels.length - 1][0] &&
          simplifiedPixels[0][1] === simplifiedPixels[simplifiedPixels.length - 1][1]
        ) {
          simplifiedPixels = simplifiedPixels.slice(0, -1);
        }
        while (simplifiedPixels.length > 14 && eps < 28) {
          eps += 2.5;
          let next = rdpSimplify([...rawContour, rawContour[0]], eps);
          if (next.length > 1 && next[0][0] === next[next.length - 1][0] && next[0][1] === next[next.length - 1][1]) {
            next = next.slice(0, -1);
          }
          if (next.length >= 3) simplifiedPixels = next;
          else break;
        }
      }
    }

    // 5. Fallback to 36-Ray Radial Edge-Snap CV if region growing leaked or fragmented
    if (simplifiedPixels.length < 3) {
      method = 'radial_edge_snap';
      simplifiedPixels = detectRadialFieldBoundary(
        rArr,
        gArr,
        bArr,
        grad,
        size,
        seedX,
        seedY,
        mr,
        mg,
        mb,
        baseTol
      );
    }

    // Always fit a crisp, field-aligned 4-corner quadrilateral to the detected field pixels
    const fourCorners = fitOrientedFourCorners(simplifiedPixels);

    const lngLatPoints: LngLatTuple[] = fourCorners.map(([px, py]) =>
      worldPixelToLngLat(originWorldX + px, originWorldY + py, DETECT_ZOOM)
    );

    const check = validateAndMeasurePolygon(lngLatPoints);
    if (!check.valid || check.areaAcres < 0.03) {
      return {
        detected: false,
        points: [],
        areaAcres: 0,
        method: 'manual_fallback',
        message: 'Could not form a clean 4-corner boundary here. Click 4 corners on the satellite map to outline your farm.',
      };
    }

    return {
      detected: true,
      points: lngLatPoints,
      areaAcres: check.areaAcres,
      method,
      message:
        method === 'satellite_cv_segmentation'
          ? 'Detected 4-corner farm boundary aligned to the satellite field edges. Drag any corner to fine-tune.'
          : 'Snapped 4 corners to the surrounding field edges. Drag any corner to fine-tune.',
    };
  } catch {
    return {
      detected: false,
      points: [],
      areaAcres: 0,
      method: 'manual_fallback',
      message: 'Could not load satellite imagery right now. Click corners on the map to outline your farm.',
    };
  }
}
