import * as turf from '@turf/turf';
import type { GeoPolygon, LngLatTuple } from '@/types/iotrex';

export const SQM_PER_ACRE = 4046.8564224;
export const SQM_PER_HECTARE = 10000;

export interface PolygonValidationResult {
  valid: boolean;
  error?: string;
  geometry?: GeoPolygon;
  areaSqm: number;
  areaAcres: number;
  perimeterMeters: number;
  centroid?: LngLatTuple;
  bbox?: [number, number, number, number];
}

export function closeRing(points: LngLatTuple[]): LngLatTuple[] {
  if (points.length === 0) return [];
  const first = points[0];
  const last = points[points.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) {
    return points;
  }
  return [...points, [first[0], first[1]]];
}

export function validateAndMeasurePolygon(rawPoints: LngLatTuple[]): PolygonValidationResult {
  const uniquePoints = rawPoints.filter((pt, idx, arr) => {
    if (idx === 0) return true;
    return pt[0] !== arr[idx - 1][0] || pt[1] !== arr[idx - 1][1];
  });

  if (uniquePoints.length < 3) {
    return {
      valid: false,
      error: 'A valid polygon requires at least 3 distinct vertices.',
      areaSqm: 0,
      areaAcres: 0,
      perimeterMeters: 0,
    };
  }

  for (const [lng, lat] of uniquePoints) {
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || lng < -180 || lng > 180 || lat < -90 || lat > 90) {
      return {
        valid: false,
        error: 'Polygon contains coordinates outside valid WGS84 (EPSG:4326) bounds.',
        areaSqm: 0,
        areaAcres: 0,
        perimeterMeters: 0,
      };
    }
  }

  const ring = closeRing(uniquePoints);
  if (ring.length < 4) {
    return {
      valid: false,
      error: 'Closed polygon ring must contain at least 4 coordinates.',
      areaSqm: 0,
      areaAcres: 0,
      perimeterMeters: 0,
    };
  }

  const poly = turf.polygon([ring]);

  // Self-intersection check
  const kinks = turf.kinks(poly);
  if (kinks.features.length > 0) {
    return {
      valid: false,
      error: 'Polygon edges self-intersect. Undo or reposition overlapping vertices.',
      areaSqm: 0,
      areaAcres: 0,
      perimeterMeters: 0,
    };
  }

  // Geodesic area in m² (WGS84 ellipsoid — never raw degree math)
  const areaSqm = turf.area(poly);
  if (!Number.isFinite(areaSqm) || areaSqm < 10) {
    return {
      valid: false,
      error: 'Polygon area is too small or zero (minimum 10 m²).',
      areaSqm: 0,
      areaAcres: 0,
      perimeterMeters: 0,
    };
  }

  const line = turf.lineString(ring);
  const perimeterMeters = turf.length(line, { units: 'meters' });
  const centroidFeat = turf.centroid(poly);
  const [cLng, cLat] = centroidFeat.geometry.coordinates;
  const bbox = turf.bbox(poly) as [number, number, number, number];

  return {
    valid: true,
    geometry: { type: 'Polygon', coordinates: [ring] },
    areaSqm,
    areaAcres: areaSqm / SQM_PER_ACRE,
    perimeterMeters,
    centroid: [cLng, cLat],
    bbox,
  };
}

export function measureLineDistanceMeters(points: LngLatTuple[]): number {
  if (points.length < 2) return 0;
  const line = turf.lineString(points);
  return turf.length(line, { units: 'meters' });
}

export function getPolygonBbox(geometry: GeoPolygon): [number, number, number, number] {
  return turf.bbox(turf.polygon(geometry.coordinates)) as [number, number, number, number];
}
