import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/lib/mapWorker';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CloudSun,
  Compass,
  Droplets,
  FileEdit,
  Flame,
  History,
  Leaf,
  Lock,
  Maximize2,
  Minimize2,
  Plus,
  Radio,
  RotateCcw,
  Satellite,
  Sprout,
  Thermometer,
} from 'lucide-react';
import { useFarmContext } from '@/context/FarmContext';
import { fetchFarmWeather, type FarmWeatherBundle } from '@/services/weatherService';
import {
  generateClippedFarmHeatmap,
  type ClippedHeatmapResult,
  type PixelHealthStats,
} from '@/lib/farmHeatmapGenerator';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageReveal, SpectrumMeter, SpotlightCard, TickedArcGauge } from '@/components/ui/craft';
import { cn } from '@/lib/utils';
import { areaStateLabel, FARMER_MESSAGES, thermalEvidenceLabel } from '@/lib/farmerCopy';
import { SensorTelemetryCharts } from '@/components/charts/SensorTelemetryCharts';
import { FarmHardwareNodesPanel } from '@/components/charts/FarmHardwareNodesPanel';
import { FrostedChartTooltip } from '@/components/charts/FarmCharts';
import { dateLocale } from '@/lib/languages';
import { useTranslation } from 'react-i18next';
import { overallAreaState } from '@/lib/records';
import type { FarmSection } from '@/types/iotrex';

type MapLayerMode = 'vegetation' | 'thermal' | 'moisture' | 'satellite' | 'sensors';

const LAYER_PILLS: Array<{ id: MapLayerMode; label: string; icon: typeof Leaf }> = [
  { id: 'thermal', label: 'Thermal & Heat', icon: Flame },
  { id: 'vegetation', label: 'Vegetation Health', icon: Leaf },
  { id: 'moisture', label: 'Moisture', icon: Droplets },
  { id: 'satellite', label: 'Satellite', icon: Satellite },
  { id: 'sensors', label: 'Sensors', icon: Radio },
];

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
    'farm-boundary': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
    'farm-zones': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
  },
  layers: [
    {
      id: 'satellite-basemap',
      type: 'raster',
      source: 'esri-world-imagery',
    },
    {
      id: 'farm-boundary-fill',
      type: 'fill',
      source: 'farm-boundary',
      paint: { 'fill-color': '#14532d', 'fill-opacity': 0.08 },
    },
    {
      id: 'farm-zones-fill',
      type: 'fill',
      source: 'farm-zones',
      paint: {
        'fill-color': ['get', 'fillColor'],
        'fill-opacity': ['case', ['boolean', ['get', 'isSelected'], false], 0.22, 0.06],
      },
    },
    {
      id: 'farm-zones-outline',
      type: 'line',
      source: 'farm-zones',
      paint: {
        'line-color': '#10b981',
        'line-width': 0,
        'line-opacity': 0,
      },
    },
    {
      id: 'farm-boundary-outline',
      type: 'line',
      source: 'farm-boundary',
      paint: { 'line-color': '#10b981', 'line-width': 0, 'line-opacity': 0 },
    },
  ],
};

function getThermalAssessment(weather: FarmWeatherBundle | null, cropName: string) {
  const lowerCrop = cropName.toLowerCase();
  const thresholdC =
    lowerCrop.includes('wheat') || lowerCrop.includes('potato')
      ? 31
      : lowerCrop.includes('rice') || lowerCrop.includes('paddy')
        ? 35
        : 34;

  if (weather?.current) {
    const t = weather.current.temperatureC;
    const stressLevel =
      t >= thresholdC + 4
        ? ('critical' as const)
        : t >= thresholdC + 1.5
          ? ('high_stress' as const)
          : t >= thresholdC - 1
            ? ('elevated' as const)
            : ('cool_normal' as const);
    return {
      evidenceType: 'ai_inferred_heat_stress' as const,
      stressLevel,
      tempC: t,
      thresholdC,
      summary:
        stressLevel === 'cool_normal'
          ? 'Estimated heat stress is low based on local weather and canopy cover (not a thermal camera image).'
          : 'Estimated heat stress is elevated on exposed soil patches based on local weather and canopy cover (not a thermal camera image).',
    };
  }

  return {
    evidenceType: 'unavailable' as const,
    stressLevel: 'unavailable' as const,
    tempC: null,
    thresholdC,
    summary: FARMER_MESSAGES.THERMAL_UNAVAILABLE.body,
  };
}

export function MyFarmsPage() {
  const { i18n } = useTranslation();
  const { activeFarms, activeFarm, setActiveFarmId, formatArea, sensorMode, tempUnit } = useFarmContext();
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [activeLayer, setActiveLayer] = useState<MapLayerMode>('thermal');
  const [showHistoricalCompare, setShowHistoricalCompare] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [weather, setWeather] = useState<FarmWeatherBundle | null>(null);
  const [heatmap, setHeatmap] = useState<ClippedHeatmapResult | null>(null);
  const [canopyStats, setCanopyStats] = useState<PixelHealthStats | null>(null);
  const [heatmapLoading, setHeatmapLoading] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const zoneMarkersRef = useRef<maplibregl.Marker[]>([]);
  const [svgBorders, setSvgBorders] = useState<{
    farmPath: string;
    farmVertices: Array<{ x: number; y: number }>;
    zones: Array<{ id: string; points: string; isSelected: boolean }>;
  }>({ farmPath: '', farmVertices: [], zones: [] });

  const farm = activeFarm ?? activeFarms[0] ?? null;

  // Also covers leaving fullscreen with the Esc key.
  useEffect(() => {
    const sync = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    setSelectedZoneId(null);
  }, [farm?.id]);

  // Fetch live coordinate-scoped weather
  useEffect(() => {
    if (!farm) return;
    let cancelled = false;
    // The weather of the farm that was open before must not be shown for this one.
    setWeather((shown) => (shown?.farmId === farm.id ? shown : null));
    fetchFarmWeather(farm.id, farm.centroid[1], farm.centroid[0])
      .then((res) => {
        if (!cancelled) setWeather(res);
      })
      .catch(() => {
        if (!cancelled) setWeather(null);
      });
    return () => {
      cancelled = true;
    };
  }, [farm]);

  const selectedZone: FarmSection | null = useMemo(
    () => farm?.sections.find((s) => s.id === selectedZoneId) ?? null,
    [farm, selectedZoneId]
  );

  const selectedZoneIndex = useMemo(
    () => (farm && selectedZone ? farm.sections.findIndex((s) => s.id === selectedZone.id) : -1),
    [farm, selectedZone]
  );

  const zoneHasSensor = (idx: number) => sensorMode === 'B_CONNECTED' && idx === 0;

  // Read live field sensor telemetry (shared origin localStorage) when sensors are connected;
  // otherwise null triggers automatic satellite fallback in generateClippedFarmHeatmap.
  const liveSensorReadings = useMemo(() => {
    if (sensorMode !== 'B_CONNECTED') {
      return { connected: false, soilMoisturePct: null as number | null, temperatureC: null as number | null };
    }
    try {
      const raw = localStorage.getItem('iotrex_cached_sensor_data');
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
      const n2 = (parsed?.node2 as Record<string, unknown> | undefined) ?? undefined;
      const smRaw = n2?.soil_moisture ?? parsed?.soil_moisture ?? parsed?.soilMoisture;
      const tempRaw = n2?.temperature ?? parsed?.temperature;
      const sm = typeof smRaw === 'number' && Number.isFinite(smRaw) ? smRaw : null;
      const tc = typeof tempRaw === 'number' && Number.isFinite(tempRaw) ? tempRaw : null;
      return { connected: true, soilMoisturePct: sm, temperatureC: tc };
    } catch {
      return { connected: true, soilMoisturePct: null as number | null, temperatureC: null as number | null };
    }
  }, [sensorMode]);

  const activePolygon = useMemo(() => {
    if (!farm) return null;
    if (selectedZone) return selectedZone.geometry;
    const latest = farm.boundaryVersions[farm.boundaryVersions.length - 1] ?? farm.boundaryVersions[0];
    return latest?.geometry ?? farm.boundary;
  }, [farm, selectedZone]);

  // Generate real pixel-by-pixel clipped heatmap (Thermal / Vegetation / Moisture)
  // and always keep Farm Canopy Summary & Area by Condition computed automatically even on Satellite / Sensors!
  useEffect(() => {
    if (!activePolygon) {
      setHeatmap(null);
      setCanopyStats(null);
      return;
    }
    let cancelled = false;
    const isOverlayLayer = activeLayer !== 'satellite' && activeLayer !== 'sensors';
    if (!isOverlayLayer) {
      setHeatmap(null);
    }
    setHeatmapLoading(isOverlayLayer);
    generateClippedFarmHeatmap(
      activePolygon,
      isOverlayLayer ? activeLayer : 'vegetation',
      weather?.current?.temperatureC ?? null,
      liveSensorReadings
    )
      .then((res) => {
        if (cancelled) return;
        if (isOverlayLayer) setHeatmap(res);
        if (res?.stats) setCanopyStats(res.stats);
      })
      .finally(() => {
        if (!cancelled) setHeatmapLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePolygon, activeLayer, weather?.current?.temperatureC, liveSensorReadings]);

  // Initialize MapLibre GL JS
  useEffect(() => {
    if (!mapDivRef.current || !farm) return;
    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const map = new maplibregl.Map({
      container: mapDivRef.current,
      style: SATELLITE_STYLE,
      center: farm.centroid,
      zoom: 16,
      attributionControl: false,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right');
    mapRef.current = map;

    map.on('load', () => {
      map.on('click', 'farm-zones-fill', (e: maplibregl.MapLayerMouseEvent) => {
        const zId = e.features?.[0]?.properties?.zoneId as string | undefined;
        if (zId) setSelectedZoneId(zId);
      });
      map.on('mouseenter', 'farm-zones-fill', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'farm-zones-fill', () => {
        map.getCanvas().style.cursor = '';
      });
    });

    return () => {
      zoneMarkersRef.current.forEach((m) => m.remove());
      zoneMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farm?.id]);

  // Sync clipped pixel heatmap raster overlay onto MapLibre (underneath white zone borders!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyRaster = () => {
      if (map.getLayer('farm-heatmap-layer')) map.removeLayer('farm-heatmap-layer');
      if (map.getSource('farm-heatmap')) map.removeSource('farm-heatmap');

      if (!heatmap) return;
      map.addSource('farm-heatmap', {
        type: 'image',
        url: heatmap.dataUrl,
        coordinates: heatmap.coordinates,
      });
      // Insert strictly below farm-zones-outline so white zone lines & outer border stay crisp on top!
      map.addLayer(
        {
          id: 'farm-heatmap-layer',
          type: 'raster',
          source: 'farm-heatmap',
          paint: { 'raster-opacity': 0.58, 'raster-fade-duration': 150 },
        },
        map.getLayer('farm-zones-outline') ? 'farm-zones-outline' : undefined
      );
    };

    if (map.getSource('farm-boundary')) applyRaster();
    else map.once('load', applyRaster);
  }, [heatmap]);

  // Sync Farm Boundary, Zones GeoJSON & Clickable Zone Badges
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !farm) return;

    const currentVer = farm.boundaryVersions[farm.boundaryVersions.length - 1] ?? farm.boundaryVersions[0];
    const boundaryGeom = currentVer?.geometry ?? farm.boundary;

    const syncVectors = () => {
      const bSrc = map.getSource('farm-boundary') as maplibregl.GeoJSONSource | undefined;
      const zSrc = map.getSource('farm-zones') as maplibregl.GeoJSONSource | undefined;
      if (!bSrc || !zSrc) return;

      if (boundaryGeom) {
        bSrc.setData({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: { name: farm.name }, geometry: boundaryGeom }],
        });
      }

      zSrc.setData({
        type: 'FeatureCollection',
        features: farm.sections.map((sec) => ({
          type: 'Feature',
          properties: {
            zoneId: sec.id,
            isSelected: sec.id === selectedZoneId,
            fillColor: sec.colorHex || '#16a34a',
          },
          geometry: sec.geometry,
        })),
      });
    };

    if (map.getSource('farm-boundary')) syncVectors();
    else map.once('load', syncVectors);

    zoneMarkersRef.current.forEach((m) => m.remove());
    zoneMarkersRef.current = [];

    farm.sections.forEach((sec) => {
      const ring = sec.geometry.coordinates[0];
      if (!ring || ring.length < 3) return;
      const uniquePts = ring.slice(0, -1);
      const avgLng = uniquePts.reduce((s, p) => s + p[0], 0) / uniquePts.length;
      const avgLat = uniquePts.reduce((s, p) => s + p[1], 0) / uniquePts.length;
      const isSel = sec.id === selectedZoneId;

      const dotColor =
        sec.areaState === 'GREEN'
          ? '#34d399'
          : sec.areaState === 'YELLOW'
            ? '#facc15'
            : sec.areaState === 'ORANGE'
              ? '#fb923c'
              : sec.areaState === 'RED'
                ? '#f87171'
                : '#94a3b8';

      const btn = document.createElement('button');
      btn.type = 'button';
      const dot = document.createElement('span');
      dot.style.cssText = `display:inline-block;width:7px;height:7px;border-radius:9999px;background:${dotColor};box-shadow:0 0 8px ${dotColor};margin-right:6px;vertical-align:middle;`;
      const label = document.createElement('span');
      label.textContent = sec.name;
      btn.append(dot, label);
      btn.style.padding = '5px 11px';
      btn.style.borderRadius = '9999px';
      btn.style.background = isSel ? 'rgba(20, 83, 45, 0.94)' : 'rgba(11, 41, 25, 0.78)';
      btn.style.backdropFilter = 'blur(12px)';
      btn.style.color = '#ffffff';
      btn.style.border = isSel ? '1.5px solid #fbbf24' : '1px solid rgba(52, 211, 153, 0.35)';
      btn.style.fontSize = '11px';
      btn.style.fontWeight = '700';
      btn.style.cursor = 'pointer';
      btn.style.whiteSpace = 'nowrap';
      btn.style.boxShadow = isSel
        ? '0 6px 18px rgba(251, 191, 36, 0.35)'
        : '0 4px 14px rgba(4, 24, 14, 0.45)';
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setSelectedZoneId(sec.id);
      });

      const marker = new maplibregl.Marker({ element: btn }).setLngLat([avgLng, avgLat]).addTo(map);
      zoneMarkersRef.current.push(marker);
    });
  }, [farm, selectedZoneId]);

  // Project farm & zone boundaries to crisp SVG overlay on every pan/zoom/selection change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !farm) return;

    const projectRing = (ring: [number, number][]) =>
      ring
        .slice(0, -1)
        .map((pt) => {
          const p = map.project(pt);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(' ');

    const recomputeSvg = () => {
      const latest = farm.boundaryVersions[farm.boundaryVersions.length - 1] ?? farm.boundaryVersions[0];
      const bRing = (latest?.geometry ?? farm.boundary)?.coordinates[0] ?? [];
      const farmVertices = bRing.slice(0, -1).map((pt) => {
        const p = map.project(pt);
        return { x: Number(p.x.toFixed(1)), y: Number(p.y.toFixed(1)) };
      });
      setSvgBorders({
        farmPath: bRing.length >= 3 ? projectRing(bRing) : '',
        farmVertices,
        zones: farm.sections.map((sec) => ({
          id: sec.id,
          points: projectRing(sec.geometry.coordinates[0] ?? []),
          isSelected: sec.id === selectedZoneId,
        })),
      });
    };

    recomputeSvg();
    map.on('move', recomputeSvg);
    map.on('resize', recomputeSvg);
    return () => {
      map.off('move', recomputeSvg);
      map.off('resize', recomputeSvg);
    };
  }, [farm, selectedZoneId]);

  // Fit bounds smoothly onto selected zone or entire farm
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activePolygon) return;
    const ring = activePolygon.coordinates[0];
    if (ring && ring.length >= 3) {
      const bounds = new maplibregl.LngLatBounds();
      ring.forEach((pt) => bounds.extend(pt));
      map.fitBounds(bounds, {
        padding: selectedZone ? 90 : 55,
        maxZoom: 17.3,
        duration: 550,
      });
    }
  }, [activePolygon, selectedZone]);

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen().catch(() => {});
    } else {
      await document.exitFullscreen().catch(() => {});
    }
  };

  if (!farm) {
    return (
      <PageReveal>
        <SpotlightCard className="bg-editorial-dots flex min-h-[420px] flex-col items-center justify-center p-10 text-center">
          <div className="mx-auto flex max-w-md flex-col items-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-800 to-emerald-600 text-white shadow-md">
              <Compass className="h-7 w-7" />
            </div>
            <h1 className="mt-4 font-display text-2xl font-bold text-foreground">No registered farms yet</h1>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              Register your first farm to view its thermal & vegetation heatmap, registered zones, and detailed zone analytics.
            </p>
            <Button asChild size="lg" className="mt-6 rounded-xl shadow-sm">
              <Link to="/register-farm">
                <Plus className="mr-2 h-4 w-4" /> Register Your First Farm
              </Link>
            </Button>
          </div>
        </SpotlightCard>
      </PageReveal>
    );
  }

  const thermal = getThermalAssessment(weather, selectedZone?.cropName ?? farm.sections[0]?.cropName ?? 'Mixed crop');
  const thermalMeta = thermalEvidenceLabel(thermal.evidenceType);
  const formatTemp = (c: number | null) =>
    c === null ? '—' : tempUnit === 'F' ? `${Math.round((c * 9) / 5 + 32)}°F` : `${Math.round(c * 10) / 10}°C`;

  const scopeAreaAcres = selectedZone ? selectedZone.areaAcres : farm.areaAcres;
  const stats = heatmap?.stats ?? canopyStats;

  const healthBreakdown = stats
    ? [
        { label: 'High Health / Cool', range: '0.66 – 1.00', pct: stats.highPct, acres: (scopeAreaAcres * stats.highPct) / 100, color: '#16a34a' },
        { label: 'Moderate', range: '0.44 – 0.66', pct: stats.moderatePct, acres: (scopeAreaAcres * stats.moderatePct) / 100, color: '#eab308' },
        { label: 'Low / Warm', range: '0.25 – 0.44', pct: stats.lowPct, acres: (scopeAreaAcres * stats.lowPct) / 100, color: '#f97316' },
        { label: 'High Stress / Hot', range: '0.00 – 0.25', pct: stats.stressPct, acres: (scopeAreaAcres * stats.stressPct) / 100, color: '#dc2626' },
      ]
    : [];

  const daily7dChart = (weather?.daily7d ?? []).map((d) => {
    const dt = new Date(`${d.date}T00:00:00`);
    const weekday = Number.isNaN(dt.getTime())
      ? d.date.slice(5)
      : dt.toLocaleDateString(dateLocale(i18n.language), { weekday: 'short', day: 'numeric' });
    return {
      day: weekday,
      fullDate: d.date,
      high: tempUnit === 'F' ? Math.round((d.tempMaxC * 9) / 5 + 32) : Math.round(d.tempMaxC),
      low: tempUnit === 'F' ? Math.round((d.tempMinC * 9) / 5 + 32) : Math.round(d.tempMinC),
      rainMm: Number(d.precipSumMm.toFixed(1)),
      rainProb: Math.round(d.precipProbMaxPct),
    };
  });
  const peakTempDay = daily7dChart.reduce(
    (best, cur) => (cur.high > best.high ? cur : best),
    daily7dChart[0] ?? { day: '', high: 0, low: 0, rainMm: 0, rainProb: 0, fullDate: '' }
  );
  const total7dRainMm = Number(daily7dChart.reduce((sum, d) => sum + d.rainMm, 0).toFixed(1));
  const maxRainDomain = Math.max(10, Math.ceil(Math.max(...daily7dChart.map((d) => d.rainMm), 0) * 1.3));

  const overallState = overallAreaState(farm.sections);

  return (
    <PageReveal>
      <div ref={containerRef} className="space-y-5 bg-background">
      {/* Top Command Bar (Read-Only) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card px-4 py-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Select registered farm"
            value={farm.id}
            onChange={(e) => setActiveFarmId(e.target.value)}
            className="rounded-xl border border-border bg-background px-3 py-1.5 font-display text-base font-bold text-foreground shadow-2xs focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            {activeFarms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <Badge variant="outline" className="gap-1 rounded-full border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-emerald-800">
            <Lock className="h-3 w-3" /> Registered & Locked
          </Badge>
          <span className="hidden h-4 w-px bg-border sm:inline-block" />
          <p className="text-xs text-muted-foreground">
            <strong className="font-medium text-foreground">{farm.district}, {farm.state}</strong> ·{' '}
            <span className="font-medium tabular-nums text-foreground">{formatArea(farm.areaAcres)}</span> ·{' '}
            {farm.sections.length} zone{farm.sections.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={showHistoricalCompare ? 'default' : 'outline'}
            size="sm"
            onClick={() => setShowHistoricalCompare((v) => !v)}
          >
            <History className="mr-1.5 h-3.5 w-3.5" /> History
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link to="/corrections">
              <FileEdit className="mr-1.5 h-3.5 w-3.5" /> Request Correction
            </Link>
          </Button>
          <Button size="sm" asChild>
            <Link to="/register-farm">
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Register Farm
            </Link>
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={toggleFullscreen} aria-label="Toggle fullscreen">
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {/* BIG FULL-WIDTH SATELLITE & THERMAL HEATMAP HERO */}
      <div className="relative h-[480px] w-full overflow-hidden rounded-3xl border border-border/90 bg-stone-950 shadow-lg ring-1 ring-black/5 sm:h-[560px] lg:h-[68vh] lg:min-h-[560px] lg:max-h-[800px]">
        <div ref={mapDivRef} className="h-full w-full" />

        {/* Sleek Solid Emerald & Luminous Amber GIS Outlines (No White, No Dotted Lines) */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <defs>
            <linearGradient id="farmEmeraldBorder" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#34d399" />
              <stop offset="50%" stopColor="#10b981" />
              <stop offset="100%" stopColor="#059669" />
            </linearGradient>
            <filter id="softEmeraldGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="#10b981" floodOpacity="0.55" />
            </filter>
            <filter id="selectedZoneGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor="#fbbf24" floodOpacity="0.65" />
            </filter>
          </defs>

          {/* Subtle dim on non-selected zones when a specific zone is spotlighted */}
          {selectedZoneId
            ? svgBorders.zones
                .filter((z) => !z.isSelected && z.points)
                .map((z) => (
                  <polygon
                    key={`dim-${z.id}`}
                    points={z.points}
                    fill="rgba(2, 6, 23, 0.34)"
                    stroke="none"
                  />
                ))
            : null}

          {/* Outer Registered Farm Boundary — Sleek Solid Luminous Emerald */}
          {svgBorders.farmPath ? (
            <g filter="url(#softEmeraldGlow)">
              <polygon
                points={svgBorders.farmPath}
                fill="none"
                stroke="rgba(6, 78, 59, 0.65)"
                strokeWidth="5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <polygon
                points={svgBorders.farmPath}
                fill="none"
                stroke="url(#farmEmeraldBorder)"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          ) : null}

          {/* Unselected Registered Zone Dividers — Clean Solid Hairline (No Dashes, No White) */}
          {svgBorders.zones
            .filter((z) => !z.isSelected && z.points)
            .map((z) => (
              <polygon
                key={z.id}
                points={z.points}
                fill="none"
                stroke="rgba(52, 211, 153, 0.65)"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            ))}

          {/* Selected Zone Spotlight Border — Solid Luminous Amber Rim */}
          {svgBorders.zones
            .filter((z) => z.isSelected && z.points)
            .map((z) => (
              <g key={`sel-${z.id}`} filter="url(#selectedZoneGlow)">
                <polygon
                  points={z.points}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="2.75"
                  strokeLinejoin="round"
                />
              </g>
            ))}
        </svg>

        {/* In one flow, so the legend moves below the layer buttons on narrow screens instead of covering them */}
        <div className="pointer-events-none absolute inset-x-3.5 top-3.5 flex flex-col items-start gap-2 lg:flex-row lg:justify-between">
          {/* Floating Layer Switcher Dock (Top-Left Frosted Dark Glass) */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-2xl border border-white/15 bg-zinc-950/75 p-1.5 shadow-xl backdrop-blur-md">
            {LAYER_PILLS.map((pill) => {
              const Icon = pill.icon;
              const active = activeLayer === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setActiveLayer(pill.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all',
                    active
                      ? 'bg-emerald-600 text-white shadow-sm ring-1 ring-emerald-400/40'
                      : 'text-stone-200 hover:bg-white/10 hover:text-white'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {pill.label}
                </button>
              );
            })}
          </div>
          {/* One-line legend for small screens, where the tall one would cover the zones */}
          {activeLayer === 'thermal' || activeLayer === 'vegetation' || activeLayer === 'moisture' ? (
            <div className="flex items-center gap-2 rounded-xl bg-black/78 px-3 py-1.5 text-[10px] text-white shadow-lg backdrop-blur-md lg:hidden">
              <span>{activeLayer === 'thermal' ? 'Cool' : activeLayer === 'moisture' ? 'Moist' : 'High Stress'}</span>
              <span
                className={cn(
                  'h-2 w-24 rounded-full',
                  activeLayer === 'vegetation'
                    ? 'bg-gradient-to-r from-red-600 via-yellow-400 to-emerald-700'
                    : 'bg-gradient-to-r from-sky-500 via-yellow-400 to-red-600'
                )}
              />
              <span>{activeLayer === 'thermal' ? 'Critical Heat' : activeLayer === 'moisture' ? 'Dry' : 'High Health'}</span>
            </div>
          ) : null}
          {/* Vertical Reference-Style Colorbar Legend (Top-Right) */}
          {activeLayer === 'thermal' || activeLayer === 'vegetation' || activeLayer === 'moisture' ? (
            <div className="pointer-events-auto hidden shrink-0 rounded-xl bg-black/78 lg:block p-3 text-[11px] text-white shadow-lg backdrop-blur-md">
              <p className="font-semibold tracking-wide">
                {activeLayer === 'thermal'
                  ? 'Heat Stress'
                  : activeLayer === 'moisture'
                    ? 'Soil Moisture'
                    : 'Canopy Health'}
              </p>
              {activeLayer === 'moisture' || activeLayer === 'thermal' ? (
                <p className="mb-2 mt-0.5 text-[10px] font-medium text-emerald-300">
                  {activeLayer === 'moisture'
                    ? liveSensorReadings.connected && liveSensorReadings.soilMoisturePct !== null
                      ? `Live Sensor: ${Math.round(liveSensorReadings.soilMoisturePct)}%`
                      : 'Satellite Fallback'
                    : liveSensorReadings.connected && liveSensorReadings.temperatureC !== null
                      ? `Live Sensor: ${liveSensorReadings.temperatureC.toFixed(1)}°C`
                      : 'Satellite + Weather'}
                </p>
              ) : (
                <div className="mb-2" />
              )}
              <div className="flex items-stretch gap-2.5">
                <div
                  className={cn(
                    'h-32 w-3 rounded-full',
                    activeLayer === 'thermal' || activeLayer === 'moisture'
                      ? 'bg-gradient-to-b from-red-600 via-orange-500 via-yellow-400 via-emerald-500 to-sky-500'
                      : 'bg-gradient-to-b from-emerald-700 via-lime-400 via-yellow-400 via-orange-500 to-red-600'
                  )}
                />
                <div className="flex flex-col justify-between text-[10px] text-stone-200">
                  <span>
                    {activeLayer === 'thermal' ? 'Critical Heat' : activeLayer === 'moisture' ? 'Dry Stress' : 'High Health'}
                  </span>
                  <span>{activeLayer === 'thermal' ? 'Warm' : 'Moderate'}</span>
                  <span>
                    {activeLayer === 'thermal' ? 'Cool Canopy' : activeLayer === 'moisture' ? 'High Moisture' : 'High Stress'}
                  </span>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Selected Scope HUD & Return Button (Bottom-Left) */}
        <div className="absolute bottom-3.5 left-3.5 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2.5 rounded-2xl border border-white/15 bg-zinc-950/80 px-4 py-2 text-xs text-white shadow-xl backdrop-blur-md">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <span className="font-semibold">
              {selectedZone
                ? `${selectedZone.name} · ${selectedZone.cropName} · ${formatArea(selectedZone.areaAcres)}`
                : `${farm.name} · Entire Farm (${formatArea(farm.areaAcres)})`}
            </span>
            {heatmapLoading ? <span className="text-emerald-300">Updating layer…</span> : null}
          </div>
          {selectedZone ? (
            <Button
              size="sm"
              variant="secondary"
              className="h-9 rounded-2xl border border-white/20 bg-white/95 text-xs font-semibold text-zinc-900 shadow-lg hover:bg-white"
              onClick={() => setSelectedZoneId(null)}
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Entire Farm View
            </Button>
          ) : null}
        </div>

      </div>

      {/* CLICKABLE ZONE BOXES GRID (Right Below the Big Map) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-foreground">Farm Zones ({farm.sections.length})</h2>
            <p className="text-xs text-muted-foreground">
              Click any zone box below (or on the map above) to inspect its thermal profile, health breakdown, and charts.
            </p>
          </div>
          {weather?.current ? (
            <div className="inline-flex items-center gap-3 rounded-xl border border-border/80 bg-card px-3.5 py-1.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                <CloudSun className="h-4 w-4 text-amber-500" /> {formatTemp(weather.current.temperatureC)}
              </span>
              <span className="text-muted-foreground">Humidity {weather.current.humidityPct}%</span>
              <span className="text-muted-foreground">Wind {Math.round(weather.current.windSpeedKmh)} km/h</span>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
          {/* Entire Farm Box */}
          <motion.button
            whileHover={{ y: -3, scale: 1.01 }}
            whileTap={{ scale: 0.99 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            type="button"
            onClick={() => setSelectedZoneId(null)}
            className={cn(
              'rounded-2xl border p-4 text-left transition-colors',
              selectedZoneId === null
                ? 'border-primary bg-primary/5 ring-2 ring-primary/25 shadow-sm'
                : 'border-border/80 bg-card hover:border-primary/40 hover:shadow-md'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-foreground">Entire Farm</span>
              <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', areaStateLabel(overallState).colorClass)}>
                {areaStateLabel(overallState).label}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">{farm.name}</p>
            <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2 text-xs">
              <span className="text-muted-foreground">{farm.sections.length} zones</span>
              <span className="font-bold tabular-nums text-foreground">{formatArea(farm.areaAcres)}</span>
            </div>
          </motion.button>

          {/* Individual Registered Zone Boxes */}
          {farm.sections.map((zone, idx) => {
            const st = areaStateLabel(zone.areaState);
            const isSel = zone.id === selectedZoneId;
            return (
              <motion.button
                key={zone.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.04, duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                whileHover={{ y: -3, scale: 1.01 }}
                whileTap={{ scale: 0.99 }}
                type="button"
                onClick={() => setSelectedZoneId(zone.id)}
                className={cn(
                  'group relative overflow-hidden rounded-2xl border p-4 text-left transition-colors',
                  isSel
                    ? 'border-primary bg-primary/[0.06] ring-2 ring-primary/25 shadow-md'
                    : 'border-border/80 bg-card hover:border-primary/40 hover:shadow-md'
                )}
              >
                <div
                  className="absolute left-0 right-0 top-0 h-1"
                  style={{ backgroundColor: isSel ? '#14532d' : zone.colorHex || '#16a34a' }}
                />
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="flex items-center gap-2 text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: zone.colorHex || '#16a34a' }} />
                    {zone.name}
                  </span>
                  <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-medium', st.colorClass)}>
                    {st.label}
                  </span>
                </div>
                <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Sprout className="h-3.5 w-3.5 text-primary" /> {zone.cropName} · {zone.growthStage}
                </p>
                <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2 text-xs">
                  <span className="text-muted-foreground">
                    {zoneHasSensor(idx) ? 'Sensor active' : 'Satellite + Weather'}
                  </span>
                  <span className="font-bold tabular-nums text-foreground">{formatArea(zone.areaAcres)}</span>
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* SELECTED ZONE / FARM INTELLIGENCE PANEL (Reference Image 2 Donut + Breakdown + Thermal) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Donut Gauge Summary Card */}
        <Card className="rounded-2xl border-border/80 shadow-2xs lg:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              {selectedZone ? `${selectedZone.name} — Canopy Summary` : 'Farm Canopy Summary'}
            </CardTitle>
            <CardDescription className="text-xs">
              Measured from satellite pixels inside {selectedZone ? selectedZone.name : farm.name}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {stats && healthBreakdown.length > 0 ? (
              <div className="space-y-4">
                <TickedArcGauge
                  value={Math.round(stats.avgScore * 100)}
                  label="Canopy Score"
                  accentColor={stats.avgScore >= 0.65 ? '#16a34a' : stats.avgScore >= 0.45 ? '#eab308' : '#ea580c'}
                  stats={[
                    { label: 'Min', value: `${Math.round(stats.minScore * 100)}%` },
                    { label: 'Avg', value: `${Math.round(stats.avgScore * 100)}%` },
                    { label: 'Max', value: `${Math.round(stats.maxScore * 100)}%` },
                  ]}
                />
                <SpectrumMeter
                  value={Math.round(stats.avgScore * 100)}
                  label="Condition Spectrum"
                  statusText={
                    stats.avgScore >= 0.66
                      ? 'Healthy'
                      : stats.avgScore >= 0.45
                        ? 'Moderate'
                        : 'Needs Check'
                  }
                />
              </div>
            ) : (
              <p className="py-10 text-center text-xs text-muted-foreground">
                Switch to Thermal, Vegetation, or Moisture layer above to view pixel breakdown.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Area-by-Health Breakdown Table (Reference Image 2 Right Panel Style) */}
        <Card className="rounded-2xl border-border/80 shadow-2xs lg:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Area by Condition ({formatArea(scopeAreaAcres)})</CardTitle>
            <CardDescription className="text-xs">
              Distribution of healthy vs stressed patches inside {selectedZone ? selectedZone.name : 'entire farm'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {healthBreakdown.length > 0 ? (
              healthBreakdown.map((row) => (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 font-medium text-foreground">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: row.color }} />
                      {row.label}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      <strong className="text-foreground">{formatArea(row.acres)}</strong> · {row.pct}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${Math.min(100, row.pct)}%`, backgroundColor: row.color }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="py-10 text-center text-xs text-muted-foreground">
                Enable Thermal or Vegetation layer above to calculate area breakdown.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Thermal / Heat Stress & Action Card */}
        <Card className="rounded-2xl border-border/80 shadow-2xs lg:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center justify-between text-base">
              <span className="inline-flex items-center gap-1.5">
                <Thermometer className="h-4 w-4 text-orange-600" />
                Thermal & Heat Assessment
              </span>
              <span className="font-mono text-lg font-bold tabular-nums text-foreground">
                {formatTemp(thermal.tempC)}
              </span>
            </CardTitle>
            <CardDescription className="text-xs">{thermalMeta.badge}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="leading-relaxed text-muted-foreground">{thermal.summary}</p>
            {selectedZone ? (
              <div className="rounded-xl border border-border/80 bg-muted/25 p-3 space-y-1">
                <p className="text-foreground">
                  <strong>Crop:</strong> {selectedZone.cropName} ({selectedZone.variety || 'Standard'})
                </p>
                <p className="text-muted-foreground">
                  <strong>Growth stage:</strong> {selectedZone.growthStage} (
                  {selectedZone.stageSource === 'farmer_confirmed' ? 'Confirmed by you' : 'Estimated'})
                </p>
              </div>
            ) : null}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 p-3">
              <p className="inline-flex items-center gap-1.5 font-semibold text-emerald-900">
                {selectedZone && (selectedZone.areaState === 'ORANGE' || selectedZone.areaState === 'RED') ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-orange-600" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                )}
                Recommended Next Step
              </p>
              <p className="mt-1 leading-relaxed text-emerald-900/90">
                {stats && stats.stressPct > 20
                  ? `Inspect the red/orange patches in ${selectedZone ? selectedZone.name : farm.name} for dry soil or canopy heat stress before midday.`
                  : `Canopy conditions in ${selectedZone ? selectedZone.name : farm.name} look steady. Continue routine scouting and log irrigation in Reports.`}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* MAIN NODE (₹750), SUB-MAIN NODES PER ZONE, FARMER KYC & SENSOR CHARTS */}
      <FarmHardwareNodesPanel
        farm={farm}
        selectedZoneIndex={selectedZone ? selectedZoneIndex : null}
        tempUnit={tempUnit}
      />

      {/* LIVE 24-HOUR SENSOR & CLIMATE CHARTS */}
      <SensorTelemetryCharts
        zoneName={selectedZone ? selectedZone.name : farm.name}
        cropName={selectedZone?.cropName ?? farm.sections[0]?.cropName ?? 'Mixed crop'}
        hasZoneSensor={
          selectedZone ? zoneHasSensor(selectedZoneIndex) : sensorMode === 'B_CONNECTED' && farm.sections.length > 0
        }
        sensorsConnectedOnFarm={sensorMode === 'B_CONNECTED'}
        weather={weather}
        tempUnit={tempUnit}
      />

      {/* 7-DAY TEMPERATURE & RAINFALL FORECAST CHART */}
      {daily7dChart.length > 0 ? (
        <SpotlightCard>
          <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Calendar className="h-4 w-4 text-primary" />
                7-Day Temperature &amp; Rainfall Outlook — {selectedZone ? selectedZone.name : farm.name}
              </CardTitle>
              <CardDescription className="text-xs">
                Daily high &amp; low temperatures ({tempUnit === 'F' ? '°F' : '°C'}) and expected rainfall (mm) for field planning
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-2.5 py-1 font-semibold text-orange-800 ring-1 ring-orange-200/80">
                <span className="h-2 w-2 rounded-full bg-orange-500" />
                Peak {peakTempDay.high}{tempUnit === 'F' ? '°F' : '°C'} ({peakTempDay.day})
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-1 font-semibold text-sky-800 ring-1 ring-sky-200/80">
                <span className="h-2 w-2 rounded-full bg-sky-500" />
                7-Day Rain: {total7dRainMm} mm
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <span className="h-2.5 w-2.5 rounded-full bg-[#ea580c]" /> High Temp
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <span className="h-2.5 w-2.5 rounded-full bg-[#15803d]" /> Low Temp
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#38bdf8]" /> Rainfall (mm)
              </span>
            </div>

            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={daily7dChart} margin={{ top: 12, right: 8, left: 0, bottom: 4 }}>
                  <defs>
                    <linearGradient id="dailyHighGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#ea580c" stopOpacity={0.24} />
                      <stop offset="95%" stopColor="#ea580c" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 4" stroke="#EAEBE6" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#5f6560' }} axisLine={false} tickLine={false} />
                  <YAxis
                    yAxisId="temp"
                    domain={['dataMin - 3', 'dataMax + 3']}
                    width={44}
                    tick={{ fontSize: 11, fill: '#5f6560' }}
                    axisLine={false}
                    tickLine={false}
                    unit={tempUnit === 'F' ? '°F' : '°C'}
                  />
                  <YAxis
                    yAxisId="rain"
                    orientation="right"
                    domain={[0, maxRainDomain]}
                    width={46}
                    tick={{ fontSize: 11, fill: '#0284c7' }}
                    axisLine={false}
                    tickLine={false}
                    unit="mm"
                  />
                  <Tooltip
                    cursor={{ stroke: '#16A34A', strokeWidth: 1.5, strokeDasharray: '4 4' }}
                    content={<FrostedChartTooltip />}
                  />
                  {peakTempDay.day ? (
                    <ReferenceLine yAxisId="temp" x={peakTempDay.day} stroke="#ea580c" strokeDasharray="4 4" strokeWidth={1.5} />
                  ) : null}
                  <Bar
                    yAxisId="rain"
                    dataKey="rainMm"
                    name="Rainfall (mm)"
                    fill="#38bdf8"
                    fillOpacity={0.75}
                    radius={[8, 8, 0, 0]}
                    maxBarSize={26}
                  />
                  <Area
                    yAxisId="temp"
                    type="monotone"
                    dataKey="high"
                    name={`High (${tempUnit === 'F' ? '°F' : '°C'})`}
                    stroke="#ea580c"
                    strokeWidth={2.5}
                    fill="url(#dailyHighGrad)"
                    dot={{ r: 4, fill: '#ffffff', stroke: '#ea580c', strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: '#ea580c', stroke: '#ffffff', strokeWidth: 2 }}
                  />
                  <Line
                    yAxisId="temp"
                    type="monotone"
                    dataKey="low"
                    name={`Low (${tempUnit === 'F' ? '°F' : '°C'})`}
                    stroke="#15803d"
                    strokeWidth={2.2}
                    dot={{ r: 3.5, fill: '#ffffff', stroke: '#15803d', strokeWidth: 2 }}
                    activeDot={{ r: 5.5, fill: '#15803d', stroke: '#ffffff', strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            {/* Compact 7-Day Daily Pills */}
            <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4 lg:grid-cols-7">
              {daily7dChart.map((d) => (
                <div
                  key={d.fullDate}
                  className={cn(
                    'rounded-2xl border p-2.5 text-center text-xs transition-colors',
                    d.day === peakTempDay.day
                      ? 'border-orange-200 bg-orange-50/70'
                      : 'border-[#EAEBE6] bg-[#F4F5F2]/70'
                  )}
                >
                  <p className="font-semibold text-foreground">{d.day}</p>
                  <p className="mt-1 font-display text-sm font-bold tabular-nums text-foreground">
                    {d.high}° <span className="font-normal text-muted-foreground">/ {d.low}°</span>
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-sky-700 tabular-nums">
                    {d.rainMm > 0 ? `${d.rainMm} mm` : `${d.rainProb}% rain`}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </SpotlightCard>
      ) : null}

      {/* Historical Boundary Versions (When Toggled) */}
      {showHistoricalCompare ? (
        <Card className="rounded-2xl border-border/80 shadow-2xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Registered Boundary Version History</CardTitle>
            <CardDescription className="text-xs">
              Original boundaries are preserved whenever a formal correction is confirmed.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {farm.boundaryVersions.map((bv) => (
              <div key={bv.versionId} className="rounded-xl border border-border bg-muted/25 p-3 text-xs">
                <p className="font-semibold text-foreground">Version {bv.versionNo}</p>
                <p className="mt-0.5 tabular-nums text-muted-foreground">{formatArea(bv.areaAcres)}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{bv.reason}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
      </div>
    </PageReveal>
  );
}
