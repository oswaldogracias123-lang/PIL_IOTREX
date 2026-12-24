import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/lib/mapWorker';
import {
  Check,
  Compass,
  Crosshair,
  Eye,
  History,
  Layers,
  Maximize2,
  PenTool,
  Plus,
  Ruler,
  Satellite,
  Stethoscope,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { AreaStateBadge, ClassificationBadge } from '@/components/common/StatusBadge';
import { DataFreshness } from '@/components/common/DataFreshness';
import { ConfirmationDialog } from '@/components/common/ConfirmationDialog';
import { useFarmContext } from '@/context/FarmContext';
import {
  getPolygonBbox,
  measureLineDistanceMeters,
  validateAndMeasurePolygon,
} from '@/lib/geospatial';
import type { FarmSection, LngLatTuple } from '@/types/iotrex';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';

type WorkspaceMode = 'explore' | 'draw_boundary' | 'draw_section' | 'measure' | 'analyse' | 'inspect';

interface ManagedLayer {
  id: string;
  label: string;
  available: boolean;
  note?: string;
}

const MANAGED_16_LAYERS: ManagedLayer[] = [
  { id: 'standard_basemap', label: '01 · Standard Basemap', available: true },
  { id: 'satellite_basemap', label: '02 · Satellite Basemap', available: true },
  { id: 'farm_boundary', label: '03 · Farm Boundary', available: true },
  { id: 'virtual_sections', label: '04 · Virtual Sections', available: true },
  { id: 'crop_distribution', label: '05 · Crop Labels', available: true },
  { id: 'satellite_obs', label: '06 · Sentinel-2 Observation', available: false, note: 'Phase 8' },
  { id: 'ndvi', label: '07 · NDVI (10m)', available: false, note: 'Phase 8' },
  { id: 'ndre', label: '08 · NDRE (20m)', available: false, note: 'Phase 8' },
  { id: 'drone_imagery', label: '09 · Drone Imagery', available: false, note: 'Phase 9' },
  { id: 'ai_segmentation', label: '10 · AI Segmentation Mask', available: false, note: 'Phase 10' },
  { id: 'anomaly_polygons', label: '11 · Anomaly Polygons', available: false, note: 'Phase 11' },
  { id: 'alert_markers', label: '12 · Alert Markers', available: false, note: 'Phase 11' },
  { id: 'sensor_locations', label: '13 · Sensor Locations', available: false, note: 'Phase 5' },
  { id: 'soil_samples', label: '14 · Soil Sample Points', available: false, note: 'Phase 7' },
  { id: 'irrigation_assets', label: '15 · Irrigation Infrastructure', available: false, note: 'Phase 14' },
  { id: 'historical_obs', label: '16 · Historical Boundary Versions', available: true },
];

const SECTION_COLORS = ['#15803d', '#4d7c0f', '#0f766e', '#0369a1', '#b45309', '#7c3aed'];

function buildMapStyle(basemap: 'satellite' | 'standard'): maplibregl.StyleSpecification {
  const tileUrl =
    basemap === 'satellite'
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
      : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

  const attribution =
    basemap === 'satellite'
      ? 'Tiles © Esri — World Imagery'
      : '© OpenStreetMap contributors';

  return {
    version: 8,
    sources: {
      basemap: {
        type: 'raster',
        tiles: [tileUrl],
        tileSize: 256,
        attribution,
      },
    },
    layers: [
      {
        id: 'basemap-layer',
        type: 'raster',
        source: 'basemap',
      },
    ],
  };
}

export function DigitalFarmMapPage() {
  const navigate = useNavigate();
  const {
    activeFarm,
    updateFarmBoundary,
    addSection,
    deleteSection,
    formatArea,
  } = useFarmContext();

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const [mode, setMode] = useState<WorkspaceMode>('explore');
  const [basemap, setBasemap] = useState<'satellite' | 'standard'>('satellite');
  const [showBoundary, setShowBoundary] = useState(true);
  const [showSections, setShowSections] = useState(true);
  const [sectionOpacity, setSectionOpacity] = useState(0.35);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [selectedBoundaryVersionNo, setSelectedBoundaryVersionNo] = useState<string>('latest');

  // Drawing / Measuring State
  const [draftPoints, setDraftPoints] = useState<LngLatTuple[]>([]);
  const [boundaryReason, setBoundaryReason] = useState('');
  const [sectionName, setSectionName] = useState('');
  const [sectionCrop, setSectionCrop] = useState('Tomato');
  const [sectionVariety, setSectionVariety] = useState('Arka Rakshak');
  const [sectionPlantingDate, setSectionPlantingDate] = useState('2026-11-01');
  const [sectionColor, setSectionColor] = useState(SECTION_COLORS[0]);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [deleteSectionTarget, setDeleteSectionTarget] = useState<FarmSection | null>(null);

  const modeRef = useRef<WorkspaceMode>(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const selectedSection = useMemo(
    () => activeFarm?.sections.find((s) => s.id === selectedSectionId) ?? null,
    [activeFarm, selectedSectionId]
  );

  const displayedBoundary = useMemo(() => {
    if (!activeFarm) return null;
    if (selectedBoundaryVersionNo === 'latest') return activeFarm.boundary;
    const found = activeFarm.boundaryVersions.find(
      (v) => String(v.versionNo) === selectedBoundaryVersionNo
    );
    return found?.geometry ?? activeFarm.boundary;
  }, [activeFarm, selectedBoundaryVersionNo]);

  const draftValidation = useMemo(
    () => (draftPoints.length >= 3 ? validateAndMeasurePolygon(draftPoints) : null),
    [draftPoints]
  );

  const measuredDistanceM = useMemo(
    () => measureLineDistanceMeters(draftPoints),
    [draftPoints]
  );

  // Initialize MapLibre GL JS
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const initialCenter: [number, number] = activeFarm?.centroid ?? [73.8136, 20.0109];
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: buildMapStyle(basemap),
      center: initialCenter,
      zoom: 16,
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-left');

    map.on('load', () => {
      setMapReady(true);
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      const activeMode = modeRef.current;
      if (activeMode === 'draw_boundary' || activeMode === 'draw_section' || activeMode === 'measure') {
        const pt: LngLatTuple = [
          Number(e.lngLat.lng.toFixed(6)),
          Number(e.lngLat.lat.toFixed(6)),
        ];
        setDraftPoints((prev) => [...prev, pt]);
        setFeedback(null);
      }
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch basemap cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    setMapReady(false);
    map.setStyle(buildMapStyle(basemap));
    map.once('styledata', () => {
      setMapReady(true);
    });
  }, [basemap]);

  // Sync GeoJSON Sources & Layers (Farm Boundary, Virtual Sections, Draft Polygon/Line)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !activeFarm || !displayedBoundary) return;

    // 1. Farm Boundary Source & Layers
    const boundaryGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: showBoundary
        ? [
            {
              type: 'Feature',
              properties: { name: activeFarm.name },
              geometry: displayedBoundary,
            },
          ]
        : [],
    };

    if (map.getSource('farm-boundary')) {
      (map.getSource('farm-boundary') as maplibregl.GeoJSONSource).setData(boundaryGeoJson);
    } else {
      map.addSource('farm-boundary', { type: 'geojson', data: boundaryGeoJson });
      map.addLayer({
        id: 'farm-boundary-fill',
        type: 'fill',
        source: 'farm-boundary',
        paint: { 'fill-color': '#14532d', 'fill-opacity': 0.1 },
      });
      map.addLayer({
        id: 'farm-boundary-line',
        type: 'line',
        source: 'farm-boundary',
        paint: { 'line-color': '#facc15', 'line-width': 3 },
      });
    }

    // 2. Virtual Sections Source & Layers
    const sectionsGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: showSections
        ? activeFarm.sections.map((sec) => ({
            type: 'Feature',
            properties: {
              id: sec.id,
              name: sec.name,
              colorHex: sec.colorHex,
              selected: sec.id === selectedSectionId,
            },
            geometry: sec.geometry,
          }))
        : [],
    };

    if (map.getSource('farm-sections')) {
      (map.getSource('farm-sections') as maplibregl.GeoJSONSource).setData(sectionsGeoJson);
      map.setPaintProperty('farm-sections-fill', 'fill-opacity', sectionOpacity);
    } else {
      map.addSource('farm-sections', { type: 'geojson', data: sectionsGeoJson });
      map.addLayer({
        id: 'farm-sections-fill',
        type: 'fill',
        source: 'farm-sections',
        paint: {
          'fill-color': ['get', 'colorHex'],
          'fill-opacity': sectionOpacity,
        },
      });
      map.addLayer({
        id: 'farm-sections-outline',
        type: 'line',
        source: 'farm-sections',
        paint: {
          'line-color': '#ffffff',
          'line-width': ['case', ['boolean', ['get', 'selected'], false], 3.5, 1.8],
        },
      });

      map.on('click', 'farm-sections-fill', (ev: maplibregl.MapLayerMouseEvent) => {
        if (modeRef.current !== 'explore' && modeRef.current !== 'inspect') return;
        const feat = ev.features?.[0];
        const secId = feat?.properties?.id as string | undefined;
        if (secId) setSelectedSectionId(secId);
      });

      map.on('mouseenter', 'farm-sections-fill', () => {
        if (modeRef.current === 'explore' || modeRef.current === 'inspect') {
          map.getCanvas().style.cursor = 'pointer';
        }
      });
      map.on('mouseleave', 'farm-sections-fill', () => {
        map.getCanvas().style.cursor = '';
      });
    }

    // 3. Draft Drawing / Measurement Layer
    const draftFeatures: GeoJSON.Feature[] = [];
    if (draftPoints.length >= 2) {
      draftFeatures.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: draftPoints },
      });
    }
    if (draftPoints.length >= 3) {
      draftFeatures.push({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'Polygon',
          coordinates: [[...draftPoints, draftPoints[0]]],
        },
      });
    }
    draftPoints.forEach((pt, i) => {
      draftFeatures.push({
        type: 'Feature',
        properties: { index: i + 1 },
        geometry: { type: 'Point', coordinates: pt },
      });
    });

    const draftGeoJson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: draftFeatures,
    };

    if (map.getSource('draft-draw')) {
      (map.getSource('draft-draw') as maplibregl.GeoJSONSource).setData(draftGeoJson);
    } else {
      map.addSource('draft-draw', { type: 'geojson', data: draftGeoJson });
      map.addLayer({
        id: 'draft-fill',
        type: 'fill',
        source: 'draft-draw',
        filter: ['==', '$type', 'Polygon'],
        paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.25 },
      });
      map.addLayer({
        id: 'draft-line',
        type: 'line',
        source: 'draft-draw',
        paint: { 'line-color': '#38bdf8', 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
      });
      map.addLayer({
        id: 'draft-points',
        type: 'circle',
        source: 'draft-draw',
        filter: ['==', '$type', 'Point'],
        paint: {
          'circle-radius': 5,
          'circle-color': '#ffffff',
          'circle-stroke-color': '#0284c7',
          'circle-stroke-width': 2,
        },
      });
    }
  }, [
    mapReady,
    activeFarm,
    displayedBoundary,
    showBoundary,
    showSections,
    sectionOpacity,
    selectedSectionId,
    draftPoints,
  ]);

  // Fit map when activeFarm changes
  const fitToFarm = () => {
    const map = mapRef.current;
    if (!map || !displayedBoundary) return;
    const [minLng, minLat, maxLng, maxLat] = getPolygonBbox(displayedBoundary);
    map.fitBounds(
      [
        [minLng, minLat],
        [maxLng, maxLat],
      ],
      { padding: 56, duration: 600 }
    );
  };

  useEffect(() => {
    if (mapReady && activeFarm) {
      fitToFarm();
      setSelectedSectionId(null);
      setSelectedBoundaryVersionNo('latest');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFarm?.id, mapReady]);

  const locateGps = () => {
    if (!navigator.geolocation) {
      setFeedback({ type: 'error', text: 'Geolocation is not supported in this browser.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        mapRef.current?.flyTo({
          center: [pos.coords.longitude, pos.coords.latitude],
          zoom: 16,
          duration: 800,
        });
        setFeedback({ type: 'success', text: 'Centered map on current GPS location.' });
      },
      () => {
        setFeedback({ type: 'error', text: 'GPS permission denied or location unavailable.' });
      }
    );
  };

  const handleSaveBoundary = () => {
    if (!activeFarm) return;
    const res = updateFarmBoundary(activeFarm.id, draftPoints, boundaryReason);
    if (!res.ok) {
      setFeedback({ type: 'error', text: res.error ?? 'Invalid polygon' });
      return;
    }
    setDraftPoints([]);
    setBoundaryReason('');
    setMode('explore');
    setSelectedBoundaryVersionNo('latest');
    setFeedback({
      type: 'success',
      text: 'New boundary version saved! Previous boundary version preserved in history.',
    });
  };

  const handleSaveSection = () => {
    if (!activeFarm) return;
    if (!sectionName.trim()) {
      setFeedback({ type: 'error', text: 'Enter a section name before saving.' });
      return;
    }
    const res = addSection(activeFarm.id, {
      name: sectionName,
      colorHex: sectionColor,
      cropName: sectionCrop,
      variety: sectionVariety,
      plantingDate: sectionPlantingDate || null,
      growthStage: 'Vegetative growth',
      points: draftPoints,
    });
    if (!res.ok) {
      setFeedback({ type: 'error', text: res.error ?? 'Invalid section polygon' });
      return;
    }
    setDraftPoints([]);
    setSectionName('');
    setMode('explore');
    if (res.section) setSelectedSectionId(res.section.id);
    setFeedback({ type: 'success', text: `Virtual section "${res.section?.name}" created.` });
  };

  const switchMode = (next: WorkspaceMode) => {
    setMode(next);
    setDraftPoints([]);
    setFeedback(null);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        pageNumber="03"
        title="Digital Farm Map"
        description="Central MapLibre GL JS geographical operating interface with WGS84 geodesic validation, boundary versioning, and virtual sections."
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: 'Farm Management' }, { label: 'Digital Farm Map' }]}
        badges={
          <>
            <ClassificationBadge classification="REAL" label="MAPLIBRE + TURF GEODESIC" />
            <DataFreshness source="Satellite Layer" status="insufficient_data" detail="Phase 8" />
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={fitToFarm}>
              <Maximize2 className="mr-1.5 h-3.5 w-3.5" /> Fit Farm
            </Button>
            <Button size="sm" variant="outline" onClick={locateGps}>
              <Crosshair className="mr-1.5 h-3.5 w-3.5" /> My GPS
            </Button>
            <Button
              size="sm"
              variant={basemap === 'satellite' ? 'default' : 'outline'}
              onClick={() => setBasemap((b) => (b === 'satellite' ? 'standard' : 'satellite'))}
            >
              <Satellite className="mr-1.5 h-3.5 w-3.5" />
              {basemap === 'satellite' ? 'Satellite' : 'Standard'}
            </Button>
          </div>
        }
      />

      {/* 6 Workspace Mode Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-2">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'explore', label: 'Explore', icon: Compass },
              { id: 'draw_boundary', label: 'Draw Boundary', icon: PenTool },
              { id: 'draw_section', label: 'Draw Section', icon: Plus },
              { id: 'measure', label: 'Measure', icon: Ruler },
              { id: 'analyse', label: 'Boundary History', icon: History },
              { id: 'inspect', label: 'Inspect', icon: Eye },
            ] as const
          ).map((m) => {
            const Icon = m.icon;
            return (
              <Button
                key={m.id}
                size="sm"
                variant={mode === m.id ? 'default' : 'ghost'}
                onClick={() => switchMode(m.id)}
                className="h-8 gap-1.5 text-xs"
              >
                <Icon className="h-3.5 w-3.5" />
                {m.label}
              </Button>
            );
          })}
        </div>

        {(mode === 'draw_boundary' || mode === 'draw_section' || mode === 'measure') && (
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {draftPoints.length} pts
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              disabled={draftPoints.length === 0}
              onClick={() => setDraftPoints((p) => p.slice(0, -1))}
            >
              <Undo2 className="mr-1 h-3.5 w-3.5" /> Undo
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 text-xs"
              disabled={draftPoints.length === 0}
              onClick={() => setDraftPoints([])}
            >
              <X className="mr-1 h-3.5 w-3.5" /> Clear
            </Button>
          </div>
        )}
      </div>

      {feedback ? (
        <div
          className={cn(
            'rounded-lg border px-3.5 py-2.5 text-xs font-medium',
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          )}
        >
          {feedback.text}
        </div>
      ) : null}

      {/* Main Map + Right Inspector Grid */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* MapLibre GL Canvas */}
        <div className="relative overflow-hidden rounded-xl border border-border bg-zinc-900 lg:col-span-8 min-h-[520px]">
          <div ref={mapContainerRef} className="h-[520px] w-full lg:h-[600px]" />

          {/* Floating Mode Hint & Live Measurement */}
          <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-2">
            <div className="rounded-lg border border-white/15 bg-zinc-950/80 px-3 py-1.5 text-xs text-white backdrop-blur-md">
              {mode === 'explore' && 'Click any virtual section on the map to inspect details.'}
              {mode === 'draw_boundary' && 'Click 3+ points on the map to draw a new farm boundary version.'}
              {mode === 'draw_section' && 'Click 3+ points on the map to draw a new virtual section.'}
              {mode === 'measure' && 'Click points on the map to measure geodesic distance & area.'}
              {mode === 'analyse' && 'Compare historical boundary versions in the right panel.'}
              {mode === 'inspect' && 'Select a section to launch an IO Crop Doctor investigation.'}
            </div>
            {mode === 'measure' && draftPoints.length >= 2 ? (
              <div className="rounded-lg border border-sky-400/40 bg-zinc-950/85 px-3 py-2 font-mono text-xs text-sky-200 backdrop-blur-md tabular-nums">
                <div>Distance: {(measuredDistanceM / 1000).toFixed(3)} km ({Math.round(measuredDistanceM)} m)</div>
                {draftValidation?.valid ? (
                  <div>Enclosed Area: {formatArea(draftValidation.areaAcres)}</div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {/* Right Panel: Mode Controls + Section Details + 16-Layer Manager */}
        <div className="space-y-4 lg:col-span-4">
          {/* Draw Boundary Form */}
          {mode === 'draw_boundary' ? (
            <Card className="border-primary/40">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">Save New Boundary Version</CardTitle>
                <CardDescription className="text-xs">
                  Validated with WGS84 geodesic area &amp; Turf self-intersection checks.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {draftValidation ? (
                  draftValidation.valid ? (
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-emerald-900 font-mono tabular-nums">
                      Valid Polygon · {formatArea(draftValidation.areaAcres)} ·{' '}
                      {Math.round(draftValidation.perimeterMeters)} m perimeter
                    </div>
                  ) : (
                    <div className="rounded-lg bg-red-50 border border-red-200 p-2.5 text-red-900">
                      {draftValidation.error}
                    </div>
                  )
                ) : (
                  <p className="text-muted-foreground">Click at least 3 vertices on the map.</p>
                )}
                <Input
                  value={boundaryReason}
                  onChange={(e) => setBoundaryReason(e.target.value)}
                  placeholder="Reason (e.g. Added east parcel)"
                />
                <Button
                  size="sm"
                  className="w-full"
                  disabled={!draftValidation?.valid}
                  onClick={handleSaveBoundary}
                >
                  <Check className="mr-1.5 h-4 w-4" /> Save Boundary Version
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {/* Draw Section Form */}
          {mode === 'draw_section' ? (
            <Card className="border-primary/40">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">Create Virtual Section</CardTitle>
                <CardDescription className="text-xs">
                  Assign a crop &amp; colour to the drawn polygon.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                {draftValidation ? (
                  draftValidation.valid ? (
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2 text-emerald-900 font-mono tabular-nums">
                      Area: {formatArea(draftValidation.areaAcres)}
                    </div>
                  ) : (
                    <div className="rounded-lg bg-red-50 border border-red-200 p-2 text-red-900">
                      {draftValidation.error}
                    </div>
                  )
                ) : (
                  <p className="text-muted-foreground">Click 3+ vertices on the map.</p>
                )}
                <Input
                  value={sectionName}
                  onChange={(e) => setSectionName(e.target.value)}
                  placeholder="Section Name (e.g. Section D — West)"
                />
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    value={sectionCrop}
                    onChange={(e) => setSectionCrop(e.target.value)}
                    placeholder="Crop"
                  />
                  <Input
                    value={sectionVariety}
                    onChange={(e) => setSectionVariety(e.target.value)}
                    placeholder="Variety"
                  />
                </div>
                <Input
                  type="date"
                  value={sectionPlantingDate}
                  onChange={(e) => setSectionPlantingDate(e.target.value)}
                />
                <div className="flex items-center gap-2">
                  {SECTION_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setSectionColor(hex)}
                      className={cn(
                        'h-6 w-6 rounded-full border-2 transition-transform',
                        sectionColor === hex ? 'scale-110 border-foreground' : 'border-transparent'
                      )}
                      style={{ backgroundColor: hex }}
                      aria-label={`Color ${hex}`}
                    />
                  ))}
                </div>
                <Button
                  size="sm"
                  className="w-full"
                  disabled={!draftValidation?.valid}
                  onClick={handleSaveSection}
                >
                  <Plus className="mr-1.5 h-4 w-4" /> Save Virtual Section
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {/* Historical Boundary Version Selector */}
          {mode === 'analyse' && activeFarm ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Historical Boundary Versions</CardTitle>
                <CardDescription className="text-xs">
                  Inspect any preserved boundary version without overwriting history.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Select
                  value={selectedBoundaryVersionNo}
                  onValueChange={setSelectedBoundaryVersionNo}
                >
                  <SelectTrigger className="text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="latest">
                      Latest (v{activeFarm.boundaryVersions.length})
                    </SelectItem>
                    {activeFarm.boundaryVersions.map((bv) => (
                      <SelectItem key={bv.versionId} value={String(bv.versionNo)}>
                        v{bv.versionNo} · {formatArea(bv.areaAcres)} — {bv.reason}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CardContent>
            </Card>
          ) : null}

          {/* Selected Section Details Panel */}
          {selectedSection ? (
            <Card className="border-primary/40">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">{selectedSection.name}</CardTitle>
                  <AreaStateBadge state={selectedSection.areaState} />
                </div>
                <CardDescription className="text-xs">
                  {selectedSection.cropName} ({selectedSection.variety})
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/60 p-2.5">
                  <div>
                    <span className="text-muted-foreground">Area</span>
                    <p className="font-mono font-semibold tabular-nums">
                      {formatArea(selectedSection.areaAcres)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Growth Stage</span>
                    <p className="font-medium">{selectedSection.growthStage}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Planting Date</span>
                    <p className="font-mono tabular-nums">{selectedSection.plantingDate ?? 'Not set'}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Version</span>
                    <p className="font-mono tabular-nums">v{selectedSection.versionNo}</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    className="flex-1"
                    onClick={() => navigate('/crop-doctor')}
                  >
                    <Stethoscope className="mr-1.5 h-3.5 w-3.5" /> Investigate with Crop Doctor
                  </Button>
                  <Button
                    size="icon"
                    variant="outline"
                    className="h-8 w-8 text-destructive"
                    aria-label="Delete section"
                    onClick={() => setDeleteSectionTarget(selectedSection)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {/* 16-Layer Manager & Legend */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm">
                <Layers className="h-4 w-4 text-primary" /> Map Layer Manager (16 Layers)
              </CardTitle>
              <CardDescription className="text-xs">
                Layers enable automatically once their corresponding data exists.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2 border-b border-border pb-3 text-xs">
                <div className="flex items-center justify-between">
                  <span>03 · Farm Boundary</span>
                  <Switch checked={showBoundary} onCheckedChange={setShowBoundary} />
                </div>
                <div className="flex items-center justify-between">
                  <span>04 · Virtual Sections</span>
                  <Switch checked={showSections} onCheckedChange={setShowSections} />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>Section Opacity</span>
                    <span className="font-mono tabular-nums">{Math.round(sectionOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={0.8}
                    step={0.05}
                    value={sectionOpacity}
                    onChange={(e) => setSectionOpacity(Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </div>
              </div>

              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {MANAGED_16_LAYERS.filter((l) => !l.available).map((layer) => (
                  <div
                    key={layer.id}
                    className="flex items-center justify-between rounded-md bg-muted/50 px-2 py-1 text-muted-foreground"
                  >
                    <span className="truncate">{layer.label}</span>
                    <span className="ml-2 shrink-0 rounded bg-background px-1.5 py-0.5 font-mono text-[10px]">
                      {layer.note}
                    </span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmationDialog
        open={Boolean(deleteSectionTarget)}
        onOpenChange={(o) => !o && setDeleteSectionTarget(null)}
        title={`Delete section "${deleteSectionTarget?.name ?? ''}"?`}
        description="Removes this virtual section from the current map view."
        confirmLabel="Delete Section"
        destructive
        onConfirm={() => {
          if (activeFarm && deleteSectionTarget) {
            deleteSection(activeFarm.id, deleteSectionTarget.id);
            setSelectedSectionId(null);
          }
        }}
      />
    </div>
  );
}
