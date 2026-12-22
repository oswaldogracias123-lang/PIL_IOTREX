import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Compass,
  Cpu,
  Crosshair,
  Grid2x2,
  IdCard,
  Lock,
  MapPin,
  Minus,
  Plus,
  Radio,
  Search,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react';
import { localDateString } from '@/lib/date';
import { useFarmContext } from '@/context/FarmContext';
import { useAuth } from '@/context/AuthContext';
import { AI_WORKER_URL } from '@/lib/aiWorker';
import { uploadFarm } from '@/lib/farmSync';
import { fileToCompactDataUrl } from '@/lib/image';
import { showNotice } from '@/lib/notice';
import { validateAndMeasurePolygon } from '@/lib/geospatial';
import {
  detectFieldBoundaryFromSatellite,
  subdivideFarmIntoZones,
} from '@/lib/satelliteBoundaryDetector';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { FarmHardwareConfig, FarmSection, FarmerGovernmentProfile, LngLatTuple } from '@/types/iotrex';

const STEPS = [
  '1. Select Farm',
  '2. Adjust 4 Corners',
  '3. Divide Zones',
  '4. Sensors & Actuators',
  '5. Farm & Farmer KYC',
  '6. Confirm & Lock',
] as const;

const SATELLITE_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    'esri-world-imagery': {
      type: 'raster',
      tiles: [
        'https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt2.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
        'https://mt3.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
      ],
      tileSize: 256,
      maxzoom: 20,
      attribution: 'Imagery © Google',
    },
    'detected-fields': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
    'reg-boundary': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
    'reg-zones': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
  },
  layers: [
    { id: 'sat', type: 'raster', source: 'esri-world-imagery' },
    {
      id: 'detected-fields-fill',
      type: 'fill',
      source: 'detected-fields',
      paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.24 },
    },
    {
      id: 'detected-fields-outline',
      type: 'line',
      source: 'detected-fields',
      paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-opacity': 0.95 },
    },
    {
      id: 'reg-boundary-fill',
      type: 'fill',
      source: 'reg-boundary',
      paint: { 'fill-color': '#22c55e', 'fill-opacity': 0.28 },
    },
    {
      id: 'reg-zones-fill',
      type: 'fill',
      source: 'reg-zones',
      paint: { 'fill-color': ['get', 'colorHex'], 'fill-opacity': 0.42 },
    },
    {
      id: 'reg-zones-line',
      type: 'line',
      source: 'reg-zones',
      paint: { 'line-color': '#ffffff', 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
    },
    {
      id: 'reg-boundary-line',
      type: 'line',
      source: 'reg-boundary',
      paint: { 'line-color': '#facc15', 'line-width': 4, 'line-opacity': 1 },
    },
  ],
};

export function FarmRegistrationPage() {
  const navigate = useNavigate();
  const { createFarm, addSection, setFarmCloudId, formatArea } = useFarmContext();
  const { accessToken } = useAuth();

  const [step, setStep] = useState(0);
  const [analyzing, setAnalyzing] = useState(false);
  const [scanningAll, setScanningAll] = useState(false);
  const [autoScanOnPan, setAutoScanOnPan] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [center, setCenter] = useState<LngLatTuple>([73.8567, 18.5204]);
  const [points, setPoints] = useState<LngLatTuple[]>([]);
  const [detectedFields, setDetectedFields] = useState<
    Array<{
      field_id: string;
      points: LngLatTuple[];
      four_corners: LngLatTuple[];
      fill_color: string;
      vigor_label: string;
    }>
  >([]);
  const [candidates, setCandidates] = useState<Array<{ label: string; points: LngLatTuple[]; corner_count: number }>>([]);
  const [positivePrompts, setPositivePrompts] = useState<LngLatTuple[]>([]);
  const [negativePrompts, setNegativePrompts] = useState<LngLatTuple[]>([]);
  const [editTool, setEditTool] = useState<'drag' | 'include' | 'exclude'>('drag');
  const [forceFourCorners, setForceFourCorners] = useState<boolean>(true);
  const [detectionNote, setDetectionNote] = useState<string | null>(null);
  const [zoneCount, setZoneCount] = useState<number>(4);
  const [zoneCrops, setZoneCrops] = useState<Record<number, string>>({});
  const [farmName, setFarmName] = useState('');
  const [district, setDistrict] = useState('');
  const [stateName, setStateName] = useState('');
  const [farmType, setFarmType] = useState('Mixed Cropping');
  const [primaryCrop, setPrimaryCrop] = useState('Wheat');
  const [confirmedLock, setConfirmedLock] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Step 3: Hardware (Main Node ₹750 + Sub-Main Nodes multiplied per Zone)
  const [mainNodeEnabled, setMainNodeEnabled] = useState(true);
  const [optTurbidity, setOptTurbidity] = useState(false);
  const [optTds, setOptTds] = useState(false);
  const [optPhLevel, setOptPhLevel] = useState(false);
  const [subNodeEnabledMap, setSubNodeEnabledMap] = useState<Record<number, boolean>>({});
  const [subNodeMq2Map, setSubNodeMq2Map] = useState<Record<number, boolean>>({});

  // Step 4: Farmer Profile + Photos + Aadhaar + Govt Farmer Details
  const [farmerFullName, setFarmerFullName] = useState('');
  const [farmerMobile, setFarmerMobile] = useState('');
  const [farmerVillage, setFarmerVillage] = useState('');
  const [farmerPhotoDataUrl, setFarmerPhotoDataUrl] = useState<string | null>(null);
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [aadhaarPhotoDataUrl, setAadhaarPhotoDataUrl] = useState<string | null>(null);
  const [pmKisanId, setPmKisanId] = useState('');
  const [kccNumber, setKccNumber] = useState('');
  const [landRecordNumber, setLandRecordNumber] = useState('');
  const [soilHealthCardId, setSoilHealthCardId] = useState('');

  const handleUploadImage = (e: ChangeEvent<HTMLInputElement>, setter: (val: string | null) => void) => {
    const file = e.target.files?.[0];
    if (!file) return;
    fileToCompactDataUrl(file)
      .then(setter)
      .catch(() => showNotice({ tone: 'error', text: 'This photo could not be read. Choose a JPG, PNG or WebP image.' }));
  };

  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const centerMarkerRef = useRef<maplibregl.Marker | null>(null);
  const vertexMarkersRef = useRef<maplibregl.Marker[]>([]);
  const midpointMarkersRef = useRef<maplibregl.Marker[]>([]);
  const fieldLabelMarkersRef = useRef<maplibregl.Marker[]>([]);
  const zoneLabelMarkersRef = useRef<maplibregl.Marker[]>([]);
  const svgPolyRef = useRef<SVGPolygonElement | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const panTimerRef = useRef<number | null>(null);
  const pointsRef = useRef<LngLatTuple[]>(points);
  pointsRef.current = points;

  const validation = useMemo(
    () => (points.length >= 3 ? validateAndMeasurePolygon(points) : null),
    [points]
  );

  // Live geometric subdivision of the confirmed entire farm into N zones (default 4)
  const subdividedZones = useMemo(() => {
    if (!validation?.valid || points.length < 3) return [];
    return subdivideFarmIntoZones(points, zoneCount);
  }, [points, zoneCount, validation?.valid]);

  // Helper to update BOTH MapLibre GeoJSON AND instant 60fps SVG overlay so yellow lines ALWAYS show
  const pushBoundaryToMap = (pts: LngLatTuple[]) => {
    const map = mapRef.current;
    if (!map) return;

    // 1. Update crisp SVG polygon overlay (guaranteed visible at 60fps even during tile loads)
    if (svgPolyRef.current) {
      if (pts.length >= 2) {
        const projected = pts
          .map((p) => {
            const px = map.project(p);
            return `${px.x.toFixed(1)},${px.y.toFixed(1)}`;
          })
          .join(' ');
        svgPolyRef.current.setAttribute('points', projected);
        svgPolyRef.current.style.display = 'block';
      } else {
        svgPolyRef.current.style.display = 'none';
      }
    }

    // 2. Update MapLibre GeoJSON source
    const bSrc = map.getSource('reg-boundary') as maplibregl.GeoJSONSource | undefined;
    if (!bSrc) return;

    if (pts.length >= 3) {
      const closed = [...pts, pts[0]];
      bSrc.setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: { type: 'Polygon', coordinates: [closed] },
          },
        ],
      });
    } else if (pts.length === 2) {
      bSrc.setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: pts },
          },
        ],
      });
    } else {
      bSrc.setData({ type: 'FeatureCollection', features: [] });
    }
  };

  // Initialize interactive registration map
  useEffect(() => {
    if (!mapDivRef.current) return;
    const map = new maplibregl.Map({
      container: mapDivRef.current,
      style: SATELLITE_STYLE,
      center,
      zoom: 16.2,
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl(), 'bottom-right');
    mapRef.current = map;

    map.on('load', () => {
      map.on('mouseenter', 'detected-fields-fill', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'detected-fields-fill', () => {
        map.getCanvas().style.cursor = '';
      });
    });

    // Keep SVG boundary lines locked to map projection during pan/zoom
    map.on('move', () => {
      pushBoundaryToMap(pointsRef.current);
    });

    // Center selection pin (visible on Step 0)
    const pinEl = document.createElement('div');
    pinEl.style.width = '20px';
    pinEl.style.height = '20px';
    pinEl.style.borderRadius = '9999px';
    pinEl.style.background = '#22c55e';
    pinEl.style.border = '3px solid #ffffff';
    pinEl.style.boxShadow = '0 0 0 5px rgba(34,197,94,0.35), 0 2px 8px rgba(0,0,0,0.5)';
    centerMarkerRef.current = new maplibregl.Marker({ element: pinEl }).setLngLat(center).addTo(map);

    return () => {
      scanAbortRef.current?.abort();
      vertexMarkersRef.current.forEach((m) => m.remove());
      vertexMarkersRef.current = [];
      midpointMarkersRef.current.forEach((m) => m.remove());
      midpointMarkersRef.current = [];
      fieldLabelMarkersRef.current.forEach((m) => m.remove());
      fieldLabelMarkersRef.current = [];
      zoneLabelMarkersRef.current.forEach((m) => m.remove());
      zoneLabelMarkersRef.current = [];
      centerMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-scan surrounding fields whenever the farmer pans/scrolls the map on Step 0!
  useEffect(() => {
    const map = mapRef.current;
    if (!map || step !== 0 || !autoScanOnPan) return;

    const handleMoveEnd = () => {
      if (panTimerRef.current) window.clearTimeout(panTimerRef.current);
      panTimerRef.current = window.setTimeout(() => {
        const c = map.getCenter();
        const nextCenter: LngLatTuple = [Number(c.lng.toFixed(6)), Number(c.lat.toFixed(6))];
        setCenter(nextCenter);
        if (map.getZoom() >= 14.5) {
          void scanAllFieldsAt(nextCenter[0], nextCenter[1]);
        }
      }, 750);
    };

    map.on('moveend', handleMoveEnd);
    return () => {
      map.off('moveend', handleMoveEnd);
      if (panTimerRef.current) window.clearTimeout(panTimerRef.current);
    };
  }, [step, autoScanOnPan]);
  // Keep center pin visible only on Step 0
  useEffect(() => {
    if (!centerMarkerRef.current) return;
    centerMarkerRef.current.setLngLat(center);
    centerMarkerRef.current.getElement().style.display = step === 0 ? 'block' : 'none';
  }, [center, step]);

  // Map click handler:
  // Step 0: If user clicks a detected field (F101..), immediately select it with 4 corners + lines!
  //         Otherwise set center pin.
  // Step 1: Click to add corner OR + / - SAM 2 refine.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleClick = (e: maplibregl.MapMouseEvent) => {
      const pt: LngLatTuple = [Number(e.lngLat.lng.toFixed(6)), Number(e.lngLat.lat.toFixed(6))];
      if (step === 0) {
        if (map.getLayer('detected-fields-fill')) {
          const hits = map.queryRenderedFeatures(e.point, { layers: ['detected-fields-fill'] });
          const clickedId = hits[0]?.properties?.fieldId as string | undefined;
          if (clickedId) {
            const picked = detectedFields.find((f) => f.field_id === clickedId);
            if (picked) {
              const chosenPts = picked.four_corners.length >= 3 ? picked.four_corners : picked.points;
              setPoints(chosenPts);
              setPositivePrompts([pt]);
              setNegativePrompts([]);
              setCandidates([
                { label: '4-Corner Fit', points: picked.four_corners, corner_count: picked.four_corners.length },
                { label: 'Natural Outline', points: picked.points, corner_count: picked.points.length },
              ]);
              setDetectionNote(
                `Selected ${picked.field_id} (${picked.vigor_label}). Drag corners 1–4 or tap + midpoints to adjust.`
              );
              setStep(1);
              setTimeout(() => fitMapToPoints(chosenPts), 120);
              return;
            }
          }
        }
        setCenter(pt);
        map.easeTo({ center: pt, duration: 250 });
      } else if (step === 1) {
        if (editTool === 'include') {
          const nextPos = [...positivePrompts, pt];
          setPositivePrompts(nextPos);
          void runServerOrFallbackDetect(center, nextPos, negativePrompts, forceFourCorners);
        } else if (editTool === 'exclude') {
          const nextNeg = [...negativePrompts, pt];
          setNegativePrompts(nextNeg);
          void runServerOrFallbackDetect(center, positivePrompts, nextNeg, forceFourCorners);
        } else {
          setPoints((prev) => [...prev, pt]);
        }
      }
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, editTool, positivePrompts, negativePrompts, center, forceFourCorners, detectedFields]);

  // Sync Detected Surrounding Fields Overlay + Clickable "Field 1", "Field 2" Pill Badges on Step 0
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    fieldLabelMarkersRef.current.forEach((m) => m.remove());
    fieldLabelMarkersRef.current = [];

    const syncDetected = () => {
      const src = map.getSource('detected-fields') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      if (step === 0 && detectedFields.length > 0) {
        src.setData({
          type: 'FeatureCollection',
          features: detectedFields.map((f) => ({
            type: 'Feature',
            properties: {
              fieldId: f.field_id,
            },
            geometry: {
              type: 'Polygon',
              coordinates: [[...f.points, f.points[0]]],
            },
          })),
        });

        // Add crisp clickable "Field 1", "Field 2"... HTML badges centered on each polygon
        detectedFields.forEach((f, idx) => {
          const pts = f.four_corners.length >= 3 ? f.four_corners : f.points;
          if (!pts.length) return;
          const avgLng = pts.reduce((s, p) => s + p[0], 0) / pts.length;
          const avgLat = pts.reduce((s, p) => s + p[1], 0) / pts.length;

          const badge = document.createElement('button');
          badge.type = 'button';
          badge.textContent = `Field ${idx + 1}`;
          badge.style.padding = '2px 8px';
          badge.style.borderRadius = '9999px';
          badge.style.background = 'rgba(15, 23, 42, 0.85)';
          badge.style.color = '#ffffff';
          badge.style.border = '1.5px solid #38bdf8';
          badge.style.fontSize = '11px';
          badge.style.fontWeight = '700';
          badge.style.cursor = 'pointer';
          badge.style.whiteSpace = 'nowrap';
          badge.style.boxShadow = '0 2px 6px rgba(0,0,0,0.45)';
          badge.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const chosenPts = f.four_corners.length >= 3 ? f.four_corners : f.points;
            setPoints(chosenPts);
            setPositivePrompts([[avgLng, avgLat]]);
            setNegativePrompts([]);
            setCandidates([
              { label: '4-Corner Fit', points: f.four_corners, corner_count: f.four_corners.length },
              { label: 'Natural Outline', points: f.points, corner_count: f.points.length },
            ]);
            setDetectionNote(
              `Selected Field ${idx + 1}. Drag corners 1–4 or click + midpoints to adjust.`
            );
            setStep(1);
            setTimeout(() => fitMapToPoints(chosenPts), 120);
          });

          const m = new maplibregl.Marker({ element: badge }).setLngLat([avgLng, avgLat]).addTo(map);
          fieldLabelMarkersRef.current.push(m);
        });
      } else {
        src.setData({ type: 'FeatureCollection', features: [] });
      }
    };
    if (map.getSource('detected-fields')) syncDetected();
    else map.once('load', syncDetected);
  }, [step, detectedFields]);

  // Sync Polygon + Numbered Draggable Corner Pins (with LIVE line updates during drag!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (map.getSource('reg-boundary')) pushBoundaryToMap(points);
    else map.once('load', () => pushBoundaryToMap(points));

    // Rebuild draggable corner markers + clickable edge-midpoint "+" handles on Step 1
    vertexMarkersRef.current.forEach((m) => m.remove());
    vertexMarkersRef.current = [];
    midpointMarkersRef.current.forEach((m) => m.remove());
    midpointMarkersRef.current = [];

    if (points.length > 0 && step >= 1) {
      const isEditable = step === 1;
      points.forEach((pt, idx) => {
        const el = document.createElement('div');
        el.style.width = isEditable ? '28px' : '12px';
        el.style.height = isEditable ? '28px' : '12px';
        el.style.borderRadius = '9999px';
        el.style.background = '#facc15';
        el.style.border = '2.5px solid #14532d';
        el.style.boxShadow = '0 2px 8px rgba(0,0,0,0.55)';
        el.style.display = 'flex';
        el.style.alignItems = 'center';
        el.style.justifyContent = 'center';
        el.style.fontSize = '11px';
        el.style.fontWeight = '800';
        el.style.color = '#14532d';
        el.style.cursor = isEditable ? 'grab' : 'default';
        el.title = isEditable ? `Corner ${idx + 1} — drag to move, double-click to remove` : `Corner ${idx + 1}`;
        if (isEditable) el.textContent = String(idx + 1);

        if (isEditable) {
          el.addEventListener('dblclick', (ev) => {
            ev.stopPropagation();
            setPoints((prev) => (prev.length > 3 ? prev.filter((_, i) => i !== idx) : prev));
          });
        }

        const marker = new maplibregl.Marker({ element: el, draggable: isEditable })
          .setLngLat(pt)
          .addTo(map);

        if (isEditable) {
          marker.on('drag', () => {
            const pos = marker.getLngLat();
            const livePts = pointsRef.current.map((p, i) =>
              i === idx ? ([Number(pos.lng.toFixed(6)), Number(pos.lat.toFixed(6))] as LngLatTuple) : p
            );
            pushBoundaryToMap(livePts);
          });
          marker.on('dragend', () => {
            const pos = marker.getLngLat();
            const updated: LngLatTuple = [Number(pos.lng.toFixed(6)), Number(pos.lat.toFixed(6))];
            setPoints((prev) => prev.map((p, i) => (i === idx ? updated : p)));
          });
        }

        vertexMarkersRef.current.push(marker);

        // Edge-midpoint "+" button to split any edge cleanly (like QGIS / Google Earth)
        if (isEditable && points.length >= 3) {
          const nextPt = points[(idx + 1) % points.length];
          const mid: LngLatTuple = [
            Number(((pt[0] + nextPt[0]) / 2).toFixed(6)),
            Number(((pt[1] + nextPt[1]) / 2).toFixed(6)),
          ];
          const midEl = document.createElement('div');
          midEl.style.width = '18px';
          midEl.style.height = '18px';
          midEl.style.borderRadius = '9999px';
          midEl.style.background = 'rgba(255,255,255,0.92)';
          midEl.style.border = '1.5px solid #14532d';
          midEl.style.display = 'flex';
          midEl.style.alignItems = 'center';
          midEl.style.justifyContent = 'center';
          midEl.style.fontSize = '12px';
          midEl.style.fontWeight = '700';
          midEl.style.color = '#14532d';
          midEl.style.cursor = 'pointer';
          midEl.textContent = '+';
          midEl.title = 'Click to add a corner on this edge';
          midEl.addEventListener('click', (ev) => {
            ev.stopPropagation();
            setPoints((prev) => {
              const copy = [...prev];
              copy.splice(idx + 1, 0, mid);
              return copy;
            });
          });
          const midMarker = new maplibregl.Marker({ element: midEl }).setLngLat(mid).addTo(map);
          midpointMarkersRef.current.push(midMarker);
        }
      });
    }
  }, [points, step]);

  // Sync Subdivided Zones GeoJSON + Crisp "Zone 1", "Zone 2"... Badges on Steps 2, 3, 4
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    zoneLabelMarkersRef.current.forEach((m) => m.remove());
    zoneLabelMarkersRef.current = [];

    const syncZones = () => {
      const zSrc = map.getSource('reg-zones') as maplibregl.GeoJSONSource | undefined;
      if (!zSrc) return;
      if (step >= 2 && subdividedZones.length > 0) {
        zSrc.setData({
          type: 'FeatureCollection',
          features: subdividedZones.map((z) => ({
            type: 'Feature',
            properties: {
              colorHex: z.colorHex,
            },
            geometry: {
              type: 'Polygon',
              coordinates: [[...z.points, z.points[0]]],
            },
          })),
        });

        subdividedZones.forEach((z) => {
          if (!z.points.length) return;
          const avgLng = z.points.reduce((s, p) => s + p[0], 0) / z.points.length;
          const avgLat = z.points.reduce((s, p) => s + p[1], 0) / z.points.length;

          const badge = document.createElement('div');
          badge.textContent = `${z.name} · ${formatArea(z.areaAcres)}`;
          badge.style.padding = '3px 8px';
          badge.style.borderRadius = '8px';
          badge.style.background = 'rgba(15, 23, 42, 0.85)';
          badge.style.color = '#ffffff';
          badge.style.border = `1.5px solid ${z.colorHex}`;
          badge.style.fontSize = '11px';
          badge.style.fontWeight = '700';
          badge.style.whiteSpace = 'nowrap';
          badge.style.pointerEvents = 'none';
          badge.style.boxShadow = '0 2px 6px rgba(0,0,0,0.45)';

          const m = new maplibregl.Marker({ element: badge }).setLngLat([avgLng, avgLat]).addTo(map);
          zoneLabelMarkersRef.current.push(m);
        });
      } else {
        zSrc.setData({ type: 'FeatureCollection', features: [] });
      }
    };

    if (map.getSource('reg-zones')) syncZones();
    else map.once('load', syncZones);
  }, [step, subdividedZones, formatArea]);

  const fitMapToPoints = (pts: LngLatTuple[]) => {
    const map = mapRef.current;
    if (!map || pts.length < 3) return;
    const bounds = new maplibregl.LngLatBounds();
    pts.forEach((p) => bounds.extend(p));
    map.fitBounds(bounds, { padding: 70, maxZoom: 17.4, duration: 550 });
  };

  /**
   * Scans ALL surrounding agricultural fields around (lng, lat) using dense 10x10 SAM 2 + OpenCV.
   * Uses AbortController so rapid map scrolling cancels previous scans cleanly!
   */
  const scanAllFieldsAt = async (lng: number, lat: number) => {
    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
    }
    const controller = new AbortController();
    scanAbortRef.current = controller;

    setScanningAll(true);
    try {
      const resp = await fetch(`${AI_WORKER_URL}/boundary/detect-all`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lng, lat }),
        signal: controller.signal,
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          detected: boolean;
          field_count: number;
          fields: Array<{
            field_id: string;
            points: LngLatTuple[];
            four_corners: LngLatTuple[];
            fill_color: string;
            vigor_label: string;
          }>;
          message: string;
        };
        setDetectedFields(data.fields ?? []);
        setStatusMessage(data.message);
      } else {
        setStatusMessage('Could not scan surrounding fields right now. Click inside your farm to detect it.');
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setStatusMessage('AI field scanner is offline. Click inside your farm to outline it manually.');
    } finally {
      if (scanAbortRef.current === controller) {
        setScanningAll(false);
      }
    }
  };

  const handleSearchLocation = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    setStatusMessage(null);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(searchQuery)}`
      );
      if (!res.ok) throw new Error(`Search answered ${res.status}`);
      const rows = (await res.json()) as Array<{ lon: string; lat: string; display_name: string }>;
      if (rows[0]) {
        const pt: LngLatTuple = [Number(rows[0].lon), Number(rows[0].lat)];
        setCenter(pt);
        mapRef.current?.flyTo({ center: pt, zoom: 16.3, duration: 700 });
        setStatusMessage(`Moved to ${rows[0].display_name} — scanning all surrounding fields…`);
        await scanAllFieldsAt(pt[0], pt[1]);
      } else {
        setStatusMessage('No matching place found. Click directly on the satellite map.');
      }
    } catch {
      setStatusMessage('Could not search right now. Click directly on the satellite map.');
    } finally {
      setSearching(false);
    }
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setStatusMessage('GPS is not supported in this browser. Click directly on the map instead.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pt: LngLatTuple = [Number(pos.coords.longitude.toFixed(6)), Number(pos.coords.latitude.toFixed(6))];
        setCenter(pt);
        mapRef.current?.flyTo({ center: pt, zoom: 17 });
        setStatusMessage('Centered on your GPS location.');
      },
      () => setStatusMessage('Location permission was not granted. Click directly inside your farm on the map.')
    );
  };

  /**
   * Calls the server-side SAM 2 AI worker first (works identically on any phone/tablet/laptop
   * with a 200-byte JSON payload), with automatic local fallback if the worker isn't running.
   */
  const runServerOrFallbackDetect = async (
    targetCenter: LngLatTuple,
    posPts: LngLatTuple[],
    negPts: LngLatTuple[],
    snapFour: boolean
  ) => {
    setAnalyzing(true);
    setDetectionNote(null);


    try {
      const resp = await fetch(`${AI_WORKER_URL}/boundary/detect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lng: targetCenter[0],
          lat: targetCenter[1],
          positive_points: posPts.length ? posPts : [targetCenter],
          negative_points: negPts,
          force_four_corners: snapFour,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          detected: boolean;
          points: LngLatTuple[];
          candidates?: Array<{ label: string; points: LngLatTuple[]; corner_count: number }>;
          message: string;
        };
        setAnalyzing(false);
        if (data.detected && data.points.length >= 3) {
          setPoints(data.points);
          setCandidates(data.candidates ?? []);
          setDetectionNote(data.message);
          setStep(1);
          setTimeout(() => fitMapToPoints(data.points), 120);
          return;
        }
      }
    } catch {
      // Worker offline — fall back gracefully to local browser detector
    }

    const fallback = await detectFieldBoundaryFromSatellite(targetCenter[0], targetCenter[1]);
    setAnalyzing(false);
    if (fallback.detected && fallback.points.length >= 3) {
      setPoints(fallback.points);
      setDetectionNote(fallback.message);
      setStep(1);
      setTimeout(() => fitMapToPoints(fallback.points), 120);
    } else {
      setPoints([]);
      setDetectionNote(fallback.message);
      setStep(1);
    }
  };

  const handleDetectEntireFarm = async () => {
    const initialPos = [center];
    setPositivePrompts(initialPos);
    setNegativePrompts([]);
    setEditTool('drag');
    await runServerOrFallbackDetect(center, initialPos, [], forceFourCorners);
  };

  /**
   * Mobile "Walk My Farm" GPS Corner Marking — works 100% offline on phones!
   */
  const handleMarkGpsCorner = () => {
    if (!navigator.geolocation) {
      setDetectionNote('GPS is not available on this device. Tap corners directly on the satellite map.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pt: LngLatTuple = [Number(pos.coords.longitude.toFixed(6)), Number(pos.coords.latitude.toFixed(6))];
        setPoints((prev) => [...prev, pt]);
        mapRef.current?.flyTo({ center: pt, zoom: 17.5 });
        setDetectionNote('Marked your current GPS location as a farm corner.');
      },
      () => setDetectionNote('Location permission was not granted. Tap corners on the map instead.'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleFinalizeRegistration = async () => {
    if (!validation?.valid || !farmName.trim() || !confirmedLock) return;
    setSaving(true);
    try {
      const avgLng = points.reduce((s, p) => s + p[0], 0) / points.length;
      const avgLat = points.reduce((s, p) => s + p[1], 0) / points.length;

      const hardwareConfig: FarmHardwareConfig = {
        mainNode: {
          enabled: mainNodeEnabled,
          priceInr: 750,
          rainSensor: true,
          waterPump: true,
          turbidity: mainNodeEnabled && optTurbidity,
          tds: mainNodeEnabled && optTds,
          phLevel: mainNodeEnabled && optPhLevel,
        },
        subMainNodes: subdividedZones.map((z) => ({
          zoneIndex: z.index,
          zoneName: z.name,
          enabled: subNodeEnabledMap[z.index] ?? true,
          dht11: true,
          mq135: true,
          soilMoistureV02: true,
          mq2: (subNodeEnabledMap[z.index] ?? true) && Boolean(subNodeMq2Map[z.index]),
        })),
      };

      const farmerProfile: FarmerGovernmentProfile = {
        fullName: farmerFullName.trim(),
        mobileNumber: farmerMobile.trim(),
        village: farmerVillage.trim(),
        farmerPhotoDataUrl,
        aadhaarNumber: aadhaarNumber.trim(),
        aadhaarPhotoDataUrl,
        pmKisanId: pmKisanId.trim(),
        kccNumber: kccNumber.trim(),
        landRecordNumber: landRecordNumber.trim(),
        soilHealthCardId: soilHealthCardId.trim(),
      };

      const created = createFarm({
        name: farmName.trim(),
        description: `Registered farm (${farmType})`,
        country: 'India',
        state: stateName.trim() || 'Maharashtra',
        district: district.trim() || 'Pune',
        farmType,
        ownership: 'Owner',
        centerLng: avgLng,
        centerLat: avgLat,
        boundaryPoints: points,
        hardwareConfig,
        farmerProfile,
      });

      // Register all N subdivided zones cleanly inside the confirmed farm boundary
      const sections: FarmSection[] = [];
      for (const z of subdividedZones) {
        const added = addSection(created.id, {
          name: z.name,
          colorHex: z.colorHex,
          cropName: zoneCrops[z.index]?.trim() || primaryCrop || 'Wheat',
          variety: 'Standard',
          plantingDate: localDateString(),
          growthStage: 'Vegetative',
          points: z.points,
        });
        if (added.section) sections.push(added.section);
      }
      if (sections.length < subdividedZones.length) {
        showNotice({
          tone: 'error',
          text: `Only ${sections.length} of ${subdividedZones.length} zones could be created. Some zones are too small.`,
        });
      }

      if (accessToken) {
        const sync = await uploadFarm(created, sections, accessToken);
        if (sync.cloudId) setFarmCloudId(created.id, sync.cloudId);
        if (sync.error) {
          showNotice({
            tone: 'error',
            text: `Your farm is saved on this device, but it was not fully uploaded to your account: ${sync.error}`,
          });
        }
      }

      navigate('/farms');
    } catch (err) {
      showNotice({ tone: 'error', text: err instanceof Error ? err.message : 'The farm could not be registered.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <Link to="/farms" className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to My Farms
        </Link>
        <h1 className="mt-1 font-display text-2xl font-bold text-foreground">Register a New Farm</h1>
        <p className="text-sm text-muted-foreground">
          First select and adjust your entire farm&apos;s 4 corners, then automatically divide it into your chosen number of zones.
        </p>
      </div>

      {/* Stepper */}
      <div className="flex flex-wrap gap-2">
        {STEPS.map((label, idx) => (
          <div
            key={label}
            className={cn(
              'rounded-full border px-3 py-1 text-xs font-medium',
              idx === step
                ? 'border-primary bg-primary text-primary-foreground'
                : idx < step
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-border bg-card text-muted-foreground'
            )}
          >
            {label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left Controls */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-lg">{STEPS[step]}</CardTitle>
            <CardDescription>
              {step === 0 && 'Search your village or click inside your entire farm on the satellite map.'}
              {step === 1 && 'Drag corners 1, 2, 3, 4 on the map — the yellow boundary lines stretch live as you move them.'}
              {step === 2 && 'Choose how many zones to divide your confirmed farm into (default 4).'}
              {step === 3 && 'Select your Main Node (₹750) optional water sensors and Sub-Main Nodes multiplied across your zones.'}
              {step === 4 && 'Enter farm details along with farmer photo, Aadhaar card, and government farmer records.'}
              {step === 5 && 'Review your farm boundaries, hardware nodes, and farmer profile before locking.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* STEP 0: Select Entire Farm Location */}
            {step === 0 ? (
              <>
                <div className="flex gap-2">
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search village, district, or city..."
                    onKeyDown={(e) => e.key === 'Enter' && handleSearchLocation()}
                  />
                  <Button type="button" variant="secondary" onClick={handleSearchLocation} disabled={searching}>
                    <Search className="h-4 w-4" />
                  </Button>
                </div>
                <Button type="button" variant="outline" className="w-full" onClick={handleUseGps}>
                  <Crosshair className="mr-2 h-4 w-4" /> Use My Current GPS Location
                </Button>
                <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                  <MapPin className="mb-1 inline h-3.5 w-3.5 text-primary" /> Selected point:{' '}
                  <strong className="text-foreground">
                    {center[1].toFixed(5)}° N, {center[0].toFixed(5)}° E
                  </strong>
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={autoScanOnPan}
                    onChange={(e) => setAutoScanOnPan(e.target.checked)}
                    className="rounded border-border"
                  />
                  Automatically detect fields when I scroll or move the map
                </label>
                {statusMessage ? <p className="text-xs text-muted-foreground">{statusMessage}</p> : null}
                <Button
                  type="button"
                  className="w-full"
                  onClick={() => void scanAllFieldsAt(center[0], center[1])}
                  disabled={scanningAll || analyzing}
                >
                  {scanningAll ? (
                    <>
                      <Compass className="mr-2 h-4 w-4 animate-spin" /> Scanning All Fields in View…
                    </>
                  ) : (
                    <>
                      <Sparkles className="mr-2 h-4 w-4" /> Scan All Fields Here (Click Yours)
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  onClick={handleDetectEntireFarm}
                  disabled={analyzing || scanningAll}
                >
                  {analyzing ? (
                    <>
                      <Compass className="mr-2 h-4 w-4 animate-spin" /> Detecting 4 Farm Corners…
                    </>
                  ) : (
                    <>Detect Single Field at Green Pin (4 Corners)</>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full text-xs text-muted-foreground"
                  onClick={() => {
                    setPoints([]);
                    setDetectionNote('Click 4 corners around your entire farm on the satellite map.');
                    setStep(1);
                  }}
                >
                  Or mark the 4 corners manually on the map →
                </Button>
              </>
            ) : null}

            {/* STEP 1: Adjust 4 Draggable Corners + Live Lines */}
            {step === 1 ? (
              <>
                {detectionNote ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                    {detectionNote}
                  </div>
                ) : null}

                {/* Instant Multi-Scale AI Boundary Switcher (Smaller Plot / Best Fit / Larger Field) */}
                {candidates.length > 1 ? (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      AI Boundary Size Options
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {candidates.map((cand) => (
                        <button
                          key={cand.label}
                          type="button"
                          onClick={() => {
                            setPoints(cand.points);
                            fitMapToPoints(cand.points);
                          }}
                          className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary hover:bg-primary/5"
                        >
                          {cand.label} ({cand.corner_count} pts)
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Touch-Friendly Refinement Tools: Drag Corners, + Include, - Exclude, GPS Walk */}
                <div className="space-y-2 rounded-xl border border-border bg-muted/25 p-3">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: 'drag' as const, label: 'Drag / Add Corners' },
                      { id: 'include' as const, label: '+ Include Area' },
                      { id: 'exclude' as const, label: '− Exclude Area' },
                    ].map((tool) => (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => setEditTool(tool.id)}
                        className={cn(
                          'rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors',
                          editTool === tool.id
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {tool.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={forceFourCorners}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setForceFourCorners(next);
                          if (positivePrompts.length) {
                            void runServerOrFallbackDetect(center, positivePrompts, negativePrompts, next);
                          }
                        }}
                        className="rounded border-border"
                      />
                      Snap to 4 corners
                    </label>
                    <Button type="button" variant="outline" size="sm" onClick={handleMarkGpsCorner}>
                      <Crosshair className="mr-1.5 h-3.5 w-3.5" /> Mark GPS Corner
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPoints((prev) => prev.slice(0, -1))}
                    disabled={points.length === 0}
                  >
                    <Undo2 className="mr-1.5 h-3.5 w-3.5" /> Undo Corner
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPoints([])}
                    disabled={points.length === 0}
                  >
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Clear All
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleDetectEntireFarm}
                    disabled={analyzing}
                  >
                    <Sparkles className="mr-1.5 h-3.5 w-3.5" /> {analyzing ? 'Detecting…' : 'Re-detect'}
                  </Button>
                </div>

                {validation ? (
                  <div
                    className={cn(
                      'rounded-lg border p-3 text-xs',
                      validation.valid
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-900'
                    )}
                  >
                    {validation.valid ? (
                      <span>
                        Entire farm selected ({points.length} corners) · Total area:{' '}
                        <strong>{formatArea(validation.areaAcres)}</strong>
                      </span>
                    ) : (
                      <span>{validation.error || 'Ensure the corners form a non-overlapping boundary.'}</span>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                    Click corners on the satellite map ({points.length}/4 placed). Lines connect automatically.
                  </div>
                )}

                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setStep(0)}>Back</Button>
                  <Button className="flex-1" disabled={!validation?.valid} onClick={() => setStep(2)}>
                    Next: Divide into Zones <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              </>
            ) : null}

            {/* STEP 2: Auto-Calculate & Divide Entire Farm into N Zones (Default 4) */}
            {step === 2 ? (
              <>
                <div className="rounded-xl border border-border bg-muted/25 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                        <Grid2x2 className="h-4 w-4 text-primary" /> Number of Zones
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Auto-divides your {validation?.valid ? formatArea(validation.areaAcres) : ''} farm evenly
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setZoneCount((c) => Math.max(1, c - 1))}
                        disabled={zoneCount <= 1}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </Button>
                      <Input
                        type="number"
                        min={1}
                        max={12}
                        value={zoneCount}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          if (!Number.isNaN(val)) setZoneCount(Math.max(1, Math.min(12, val)));
                        }}
                        className="h-8 w-14 text-center font-bold tabular-nums"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setZoneCount((c) => Math.min(12, c + 1))}
                        disabled={zoneCount >= 12}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  {/* Quick Presets */}
                  <div className="flex flex-wrap gap-1.5">
                    {[1, 2, 4, 6, 8].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setZoneCount(preset)}
                        className={cn(
                          'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                          zoneCount === preset
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {preset === 1 ? '1 (Whole Farm)' : `${preset} Zones`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Live Calculated Zone Areas */}
                <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                  {subdividedZones.map((z) => (
                    <div key={z.index} className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-background px-3 py-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: z.colorHex }} />
                        <span className="font-semibold text-foreground">{z.name}</span>
                        <span className="text-muted-foreground tabular-nums">({formatArea(z.areaAcres)})</span>
                      </div>
                      <Input
                        value={zoneCrops[z.index] ?? ''}
                        onChange={(e) => setZoneCrops((prev) => ({ ...prev, [z.index]: e.target.value }))}
                        placeholder={primaryCrop || 'Crop'}
                        className="h-7 w-28 text-xs"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setStep(1)}>Back</Button>
                  <Button className="flex-1" onClick={() => setStep(3)}>
                    Continue to Sensors &amp; Actuators <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              </>
            ) : null}

            {/* STEP 3: Sensors & Actuators Selection (Main Node ₹750 + Sub-Main Nodes x Zones) */}
            {step === 3 ? (
              <div className="space-y-4">
                {/* MAIN NODE CARD */}
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#14532D] text-white">
                        <Cpu className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-foreground">Main Node — ₹750</p>
                        <p className="text-[11px] text-muted-foreground">Farm-level water &amp; weather controller</p>
                      </div>
                    </div>
                    <Switch checked={mainNodeEnabled} onCheckedChange={setMainNodeEnabled} />
                  </div>

                  {mainNodeEnabled ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-xl border border-emerald-200 bg-white px-2.5 py-2 text-[11px]">
                          <p className="font-semibold text-foreground">Rain Sensor ×1</p>
                          <span className="text-[10px] font-medium text-emerald-700">Fixed · Included</span>
                        </div>
                        <div className="rounded-xl border border-emerald-200 bg-white px-2.5 py-2 text-[11px]">
                          <p className="font-semibold text-foreground">Water Pump ×1</p>
                          <span className="text-[10px] font-medium text-emerald-700">Fixed · Actuator</span>
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-1">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Optional Main Node Sensors (Add-ons)
                        </p>
                        {[
                          { label: 'Turbidity Sensor ×1', sub: 'Water clarity (NTU)', checked: optTurbidity, set: setOptTurbidity },
                          { label: 'TDS Sensor ×1', sub: 'Total dissolved solids (ppm)', checked: optTds, set: setOptTds },
                          { label: 'pH Level Sensor ×1', sub: 'Irrigation water pH', checked: optPhLevel, set: setOptPhLevel },
                        ].map((item) => (
                          <div
                            key={item.label}
                            className="flex items-center justify-between rounded-xl border border-[#EAEBE6] bg-white px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-semibold text-foreground">{item.label}</p>
                              <p className="text-[10px] text-muted-foreground">{item.sub}</p>
                            </div>
                            <Switch checked={item.checked} onCheckedChange={item.set} />
                          </div>
                        ))}
                      </div>
                    </>
                  ) : null}
                </div>

                {/* SUB-MAIN NODES CARD (Multiplied by Zone Count) */}
                <div className="rounded-2xl border border-[#EAEBE6] bg-[#F4F5F2]/70 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-primary ring-1 ring-[#EAEBE6]">
                        <Radio className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-foreground">
                          Sub-Main Nodes × {subdividedZones.length} Zones
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Fixed: DHT11 ×1 · MQ135 ×1 · Capacitive Soil Moisture v0.2 ×1
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
                    {subdividedZones.map((z) => {
                      const enabled = subNodeEnabledMap[z.index] ?? true;
                      const mq2On = Boolean(subNodeMq2Map[z.index]);
                      return (
                        <div key={z.index} className="rounded-xl border border-[#EAEBE6] bg-white p-2.5 text-xs space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: z.colorHex }} />
                              {z.name} Sub-Node
                            </span>
                            <Switch
                              checked={enabled}
                              onCheckedChange={(v) => setSubNodeEnabledMap((p) => ({ ...p, [z.index]: v }))}
                            />
                          </div>
                          {enabled ? (
                            <div className="flex items-center justify-between rounded-lg bg-[#F4F5F2] px-2.5 py-1.5 text-[11px]">
                              <span className="font-medium text-foreground">
                                Optional: <strong>MQ2 ×1</strong> (Smoke / Gas Leak)
                              </span>
                              <Switch
                                checked={mq2On}
                                onCheckedChange={(v) => setSubNodeMq2Map((p) => ({ ...p, [z.index]: v }))}
                              />
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setStep(2)}>Back</Button>
                  <Button className="flex-1" onClick={() => setStep(4)}>
                    Continue to Farm &amp; Farmer KYC <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              </div>
            ) : null}

            {/* STEP 4: Farm Details + Farmer Photo, Aadhaar & Government Details */}
            {step === 4 ? (
              <div className="space-y-4">
                <div className="max-h-[420px] space-y-4 overflow-y-auto pr-1">
                  {/* Farm Metadata */}
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Farm Information</p>
                    <div>
                      <label className="text-xs font-medium">Farm Name *</label>
                      <Input value={farmName} onChange={(e) => setFarmName(e.target.value)} placeholder="e.g. Green Valley Farm" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-medium">District</label>
                        <Input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="e.g. Nashik" />
                      </div>
                      <div>
                        <label className="text-xs font-medium">State</label>
                        <Input value={stateName} onChange={(e) => setStateName(e.target.value)} placeholder="e.g. Maharashtra" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-medium">Farm Type</label>
                        <Input value={farmType} onChange={(e) => setFarmType(e.target.value)} />
                      </div>
                      <div>
                        <label className="text-xs font-medium">Default Crop</label>
                        <Input value={primaryCrop} onChange={(e) => setPrimaryCrop(e.target.value)} />
                      </div>
                    </div>
                  </div>

                  {/* Farmer Profile & Photo */}
                  <div className="space-y-2.5 border-t border-[#EAEBE6] pt-3">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      <IdCard className="h-3.5 w-3.5 text-primary" /> Farmer Details &amp; Aadhaar KYC
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-medium">Farmer Full Name</label>
                        <Input value={farmerFullName} onChange={(e) => setFarmerFullName(e.target.value)} placeholder="Full name as on Aadhaar" />
                      </div>
                      <div>
                        <label className="text-xs font-medium">Mobile Number</label>
                        <Input value={farmerMobile} onChange={(e) => setFarmerMobile(e.target.value)} placeholder="+91 98XXXXXXXX" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-medium">Village / Taluka</label>
                        <Input value={farmerVillage} onChange={(e) => setFarmerVillage(e.target.value)} placeholder="Village name" />
                      </div>
                      <div>
                        <label className="text-xs font-medium">Aadhaar Card Number</label>
                        <Input
                          value={aadhaarNumber}
                          onChange={(e) => setAadhaarNumber(e.target.value)}
                          placeholder="XXXX-XXXX-XXXX"
                          maxLength={14}
                        />
                      </div>
                    </div>

                    {/* Farmer Photo & Aadhaar Card Photo Uploads */}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#D6DAD2] bg-[#F4F5F2]/70 p-2.5 text-center text-[11px] hover:border-primary/50">
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleUploadImage(e, setFarmerPhotoDataUrl)}
                        />
                        {farmerPhotoDataUrl ? (
                          <img src={farmerPhotoDataUrl} alt="Farmer" className="h-12 w-12 rounded-full object-cover ring-2 ring-emerald-600/30" />
                        ) : (
                          <Camera className="h-5 w-5 text-primary" />
                        )}
                        <span className="mt-1 font-semibold text-foreground">
                          {farmerPhotoDataUrl ? 'Change Farmer Photo' : 'Upload Farmer Photo'}
                        </span>
                      </label>

                      <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#D6DAD2] bg-[#F4F5F2]/70 p-2.5 text-center text-[11px] hover:border-primary/50">
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleUploadImage(e, setAadhaarPhotoDataUrl)}
                        />
                        {aadhaarPhotoDataUrl ? (
                          <img src={aadhaarPhotoDataUrl} alt="Aadhaar Card" className="h-12 w-20 rounded-md object-cover ring-1 ring-emerald-600/30" />
                        ) : (
                          <IdCard className="h-5 w-5 text-primary" />
                        )}
                        <span className="mt-1 font-semibold text-foreground">
                          {aadhaarPhotoDataUrl ? 'Change Aadhaar Photo' : 'Upload Aadhaar Photo'}
                        </span>
                      </label>
                    </div>
                  </div>

                  {/* Government Farmer Scheme Details */}
                  <div className="space-y-2.5 border-t border-[#EAEBE6] pt-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Government Farmer Records (Optional)
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-medium">PM-KISAN ID</label>
                        <Input value={pmKisanId} onChange={(e) => setPmKisanId(e.target.value)} placeholder="e.g. MH123456789" />
                      </div>
                      <div>
                        <label className="text-xs font-medium">Kisan Credit Card (KCC)</label>
                        <Input value={kccNumber} onChange={(e) => setKccNumber(e.target.value)} placeholder="KCC number" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-medium">Land Record / 7-12 / Khasra No.</label>
                        <Input value={landRecordNumber} onChange={(e) => setLandRecordNumber(e.target.value)} placeholder="Survey / Khasra No." />
                      </div>
                      <div>
                        <label className="text-xs font-medium">Soil Health Card ID</label>
                        <Input value={soilHealthCardId} onChange={(e) => setSoilHealthCardId(e.target.value)} placeholder="SHC ID" />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setStep(3)}>Back</Button>
                  <Button className="flex-1" disabled={!farmName.trim()} onClick={() => setStep(5)}>
                    Review &amp; Confirm <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </div>
              </div>
            ) : null}

            {/* STEP 5: Final Confirmation & Lock */}
            {step === 5 ? (
              <>
                <div className="rounded-2xl border border-[#EAEBE6] bg-[#F4F5F2]/70 p-4 text-xs space-y-2.5">
                  <div className="flex items-center gap-3">
                    {farmerPhotoDataUrl ? (
                      <img src={farmerPhotoDataUrl} alt="Farmer" className="h-11 w-11 rounded-full object-cover ring-2 ring-emerald-700/20" />
                    ) : null}
                    <div>
                      <p className="font-display text-sm font-bold text-foreground">{farmName}</p>
                      <p className="text-muted-foreground">
                        {district || 'Not specified'}, {stateName || 'India'}
                        {farmerFullName ? ` · Farmer: ${farmerFullName}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 border-t border-[#EAEBE6] pt-2">
                    <p className="text-muted-foreground">
                      Area: <strong className="text-foreground">{validation?.valid ? formatArea(validation.areaAcres) : '—'}</strong>
                    </p>
                    <p className="text-muted-foreground">
                      Zones: <strong className="text-foreground">{subdividedZones.length} zones</strong>
                    </p>
                    <p className="text-muted-foreground">
                      Main Node (₹750):{' '}
                      <strong className="text-foreground">
                        {mainNodeEnabled
                          ? `Active (${[
                              'Rain',
                              'Pump',
                              optTurbidity ? 'Turbidity' : null,
                              optTds ? 'TDS' : null,
                              optPhLevel ? 'pH' : null,
                            ]
                              .filter(Boolean)
                              .join(', ')})`
                          : 'Not added'}
                      </strong>
                    </p>
                    <p className="text-muted-foreground">
                      Sub-Main Nodes:{' '}
                      <strong className="text-foreground">
                        {subdividedZones.filter((z) => subNodeEnabledMap[z.index] ?? true).length} active
                      </strong>
                    </p>
                  </div>
                  {aadhaarNumber ? (
                    <p className="text-[11px] text-emerald-800 font-medium">
                      Aadhaar KYC linked: XXXX-XXXX-{aadhaarNumber.replace(/\D/g, '').slice(-4) || 'XXXX'}
                      {pmKisanId ? ` · PM-KISAN: ${pmKisanId}` : ''}
                    </p>
                  ) : null}
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <input
                    type="checkbox"
                    checked={confirmedLock}
                    onChange={(e) => setConfirmedLock(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400"
                  />
                  <span>
                    I confirm this farm boundary, {subdividedZones.length} zones, selected hardware nodes, and farmer details are accurate.
                  </span>
                </label>

                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setStep(4)}>Back</Button>
                  <Button className="flex-1" disabled={!confirmedLock || saving} onClick={handleFinalizeRegistration}>
                    <Lock className="mr-2 h-4 w-4" />
                    {saving ? 'Registering…' : 'Confirm & Register Farm'}
                  </Button>
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>

        {/* Right Interactive Satellite Map */}
        <div className="relative h-[380px] overflow-hidden rounded-xl border border-border bg-stone-900 sm:h-[460px] lg:h-[calc(100dvh-14rem)] lg:min-h-[500px] lg:max-h-[760px] lg:col-span-7">
          <div ref={mapDivRef} className="h-full w-full" />
          {/* Bulletproof 60fps SVG Boundary Lines Overlay (always visible underneath corner pins) */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <polygon
              ref={svgPolyRef}
              style={{ display: 'none' }}
              fill={step >= 2 ? 'transparent' : 'rgba(34, 197, 94, 0.22)'}
              stroke="#facc15"
              strokeWidth="3.5"
              strokeLinejoin="round"
            />
          </svg>
          <div className="absolute left-3 top-3 rounded-lg bg-black/75 px-3 py-1.5 text-xs text-white backdrop-blur-sm">
            {step === 0
              ? detectedFields.length > 0
                ? `${detectedFields.length} fields detected — click YOUR field box on the map`
                : 'Search a location & press Enter to scan all fields'
              : step === 1
                ? 'Drag numbered corners (1–4) to stretch lines · Click + midpoints to split'
                : `Previewing ${subdividedZones.length} divided farm zones`}
          </div>
          {validation?.valid ? (
            <div className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-950/90 px-3 py-1.5 text-xs font-medium text-emerald-100">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              Total Area: {formatArea(validation.areaAcres)}
              {step >= 2 ? ` · ${subdividedZones.length} Zones` : ` · ${points.length} Corners`}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
