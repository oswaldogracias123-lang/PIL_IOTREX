import { useMemo, useState } from 'react';
import {
  Activity,
  CloudRain,
  Droplets,
  Flame,
  Gauge,
  IdCard,
  Info,
  Power,
  ShieldCheck,
  Thermometer,
  Wind,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BOTANICAL_PALETTE,
  DualWaveAreaChart,
  FrostedChartTooltip,
  PeakSplineAreaChart,
  SliderProgressBar,
} from '@/components/charts/FarmCharts';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SpotlightCard } from '@/components/ui/craft';
import type { FarmHardwareConfig, FarmSummary } from '@/types/iotrex';
import { cn } from '@/lib/utils';

interface FarmHardwareNodesPanelProps {
  farm: FarmSummary;
  selectedZoneIndex?: number | null;
  weather?: unknown;
  tempUnit?: 'C' | 'F';
  compact?: boolean;
}

function defaultHardwareForFarm(farm: FarmSummary): FarmHardwareConfig {
  return {
    mainNode: {
      enabled: true,
      priceInr: 750,
      rainSensor: true,
      waterPump: true,
      turbidity: false,
      tds: false,
      phLevel: false,
    },
    subMainNodes: farm.sections.map((sec, idx) => ({
      zoneIndex: idx,
      zoneName: sec.name,
      enabled: true,
      dht11: true,
      mq135: true,
      soilMoistureV02: true,
      mq2: true,
    })),
  };
}

/** Every reading in this panel is generated here. Remove the badge only for values that come from a real node. */
function SimulatedBadge() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200/80">
      Simulated
    </span>
  );
}

export function FarmHardwareNodesPanel({
  farm,
  selectedZoneIndex = null,
  tempUnit = 'C',
  compact = false,
}: FarmHardwareNodesPanelProps) {
  const hw = farm.hardwareConfig ?? defaultHardwareForFarm(farm);
  const profile = farm.farmerProfile;
  const [pumpActive, setPumpActive] = useState(false);

  const toTemp = (c: number) => (tempUnit === 'F' ? Math.round((c * 9) / 5 + 32) : c);
  const tempSuffix = tempUnit === 'F' ? '°F' : '°C';

  const activeSubNodes = useMemo(
    () => hw.subMainNodes.filter((n) => n.enabled),
    [hw.subMainNodes]
  );

  const visibleSubNodes = useMemo(() => {
    if (selectedZoneIndex !== null && selectedZoneIndex >= 0) {
      const match = activeSubNodes.find((n) => n.zoneIndex === selectedZoneIndex);
      return match ? [match] : activeSubNodes;
    }
    return activeSubNodes;
  }, [activeSubNodes, selectedZoneIndex]);

  const anyGasEnabled = useMemo(
    () => visibleSubNodes.some((n) => n.mq2),
    [visibleSubNodes]
  );

  const zoneMetrics = useMemo(
    () =>
      visibleSubNodes.map((node, i) => {
        const seed = (node.zoneIndex + 1) * 7 + i * 3;
        const tempC = 25 + (seed % 7);
        return {
          zoneIndex: node.zoneIndex,
          zone: node.zoneName,
          soilMoisture: 54 + (seed % 26),
          temp: toTemp(tempC),
          humidityPct: 58 + (seed % 22),
          airQualityPpm: 380 + (seed % 110),
          gasEnabled: node.mq2,
          gasPpm: node.mq2 ? 12 + (seed % 14) : 0,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleSubNodes, tempUnit]
  );

  const hourlyTrend = useMemo(() => {
    const slots = ['06:00', '09:00', '12:00', '15:00', '18:00', '21:00'];
    const baseOffset = selectedZoneIndex !== null ? selectedZoneIndex * 2 : 0;
    return slots.map((time, idx) => ({
      time,
      soilMoisture: Math.max(32, 68 - idx * 3 + (pumpActive ? 8 : 0) - baseOffset),
      temp: toTemp(23 + Math.round(Math.sin((idx / 5) * Math.PI) * 8)),
      airQuality: 390 + idx * 9,
      gasLevel: 12 + (idx % 3) * 2,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedZoneIndex, pumpActive, tempUnit]);

  const waterQualityTrend = useMemo(() => {
    const slots = ['06:00', '10:00', '14:00', '18:00', '22:00'];
    return slots.map((time, idx) => ({
      time,
      clarity: Number((2.4 + (idx % 3) * 0.4).toFixed(1)),
      purity: 318 + (idx % 4) * 14,
      ph: Number((6.7 + ((idx % 3) - 1) * 0.1).toFixed(2)),
    }));
  }, []);

  const hasWaterAddons = hw.mainNode.enabled && (hw.mainNode.turbidity || hw.mainNode.tds || hw.mainNode.phLevel);

  const hasProfileInfo = Boolean(
    profile &&
      (profile.fullName ||
        profile.aadhaarNumber ||
        profile.pmKisanId ||
        profile.kccNumber ||
        profile.landRecordNumber ||
        profile.farmerPhotoDataUrl)
  );

  const maskedAadhaar = profile?.aadhaarNumber
    ? `XXXX-XXXX-${profile.aadhaarNumber.replace(/\D/g, '').slice(-4) || 'XXXX'}`
    : null;

  return (
    <div className="space-y-5">
      {hw.mainNode.enabled || zoneMetrics.length > 0 ? (
        <p className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>Simulated sensor data.</strong> No field sensors or pump are connected yet. These values only show how
            the panel will look, so do not use them for farm decisions.
          </span>
        </p>
      ) : null}

      {/* SECTION 1: INDIVIDUAL FARM WATER & FIELD CONTROL CARDS */}
      {hw.mainNode.enabled ? (
        <div className="space-y-3">
          <div>
            <h2 className="font-display text-base font-bold text-foreground">Farm Water &amp; Climate Controls</h2>
            <p className="text-xs text-muted-foreground">Example of farm-wide status and irrigation pump control</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
            {/* Individual Card 1: Rain Status */}
            <SpotlightCard className="justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-50 text-sky-600 ring-1 ring-sky-200/70">
                  <CloudRain className="h-5 w-5" />
                </div>
                <SimulatedBadge />
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">Rain Status</p>
                <p className="mt-1 font-display text-xl font-bold tracking-tight text-foreground">Dry</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">No rain sensor connected</p>
              </div>
            </SpotlightCard>

            {/* Individual Card 2: Water Pump Control */}
            <SpotlightCard className="justify-between gap-3 p-5">
              <div className="flex items-center justify-between">
                <div
                  className={cn(
                    'flex h-10 w-10 items-center justify-center rounded-2xl ring-1 transition-colors',
                    pumpActive
                      ? 'bg-emerald-600 text-white ring-emerald-600'
                      : 'bg-emerald-50 text-emerald-700 ring-emerald-200/70'
                  )}
                >
                  <Power className="h-5 w-5" />
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setPumpActive((v) => !v)}
                  className={cn(
                    'h-7 rounded-full px-3 text-[11px] font-semibold',
                    pumpActive
                      ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                      : 'bg-[#F4F5F2] text-foreground hover:bg-emerald-100'
                  )}
                >
                  {pumpActive ? 'Stop Pump' : 'Start Pump'}
                </Button>
              </div>
              <div>
                <p className="text-xs font-medium text-muted-foreground">Water Pump</p>
                <p className="mt-1 font-display text-xl font-bold tracking-tight text-foreground">
                  {pumpActive ? 'Running' : 'Standby'}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {pumpActive ? 'Simulated only, no water is flowing' : 'No pump connected'}
                </p>
              </div>
            </SpotlightCard>

            {/* Individual Card 3 (Optional): Water Clarity */}
            {hw.mainNode.turbidity ? (
              <SpotlightCard className="justify-between gap-3 p-5">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-700 ring-1 ring-cyan-200/70">
                    <Droplets className="h-5 w-5" />
                  </div>
                  <SimulatedBadge />
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Water Clarity</p>
                  <p className="mt-1 font-display text-xl font-bold tracking-tight text-foreground tabular-nums">
                    {waterQualityTrend[waterQualityTrend.length - 1]?.clarity ?? 2.8} NTU
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">No clarity sensor connected</p>
                </div>
              </SpotlightCard>
            ) : null}

            {/* Individual Card 4 (Optional): Water Purity */}
            {hw.mainNode.tds ? (
              <SpotlightCard className="justify-between gap-3 p-5">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70">
                    <Gauge className="h-5 w-5" />
                  </div>
                  <SimulatedBadge />
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Water Purity</p>
                  <p className="mt-1 font-display text-xl font-bold tracking-tight text-foreground tabular-nums">
                    {waterQualityTrend[waterQualityTrend.length - 1]?.purity ?? 330} ppm
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">No purity sensor connected</p>
                </div>
              </SpotlightCard>
            ) : null}

            {/* Individual Card 5 (Optional): Water pH */}
            {hw.mainNode.phLevel ? (
              <SpotlightCard className="justify-between gap-3 p-5">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70">
                    <Activity className="h-5 w-5" />
                  </div>
                  <SimulatedBadge />
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Water pH</p>
                  <p className="mt-1 font-display text-xl font-bold tracking-tight text-foreground tabular-nums">
                    {waterQualityTrend[waterQualityTrend.length - 1]?.ph ?? 6.8} pH
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">No pH sensor connected</p>
                </div>
              </SpotlightCard>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* SECTION 2: INDIVIDUAL ZONE FIELD CONDITION CARDS */}
      {zoneMetrics.length > 0 ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-foreground">
                Zone Field Conditions ({zoneMetrics.length} {zoneMetrics.length === 1 ? 'Zone' : 'Zones'})
              </h2>
              <p className="text-xs text-muted-foreground">
                Example soil moisture, temperature, humidity, and air quality per zone
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {zoneMetrics.map((z, idx) => (
              <SpotlightCard key={z.zoneIndex} className="gap-4 p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-3 w-3 rounded-full ring-4 ring-emerald-50"
                      style={{ backgroundColor: BOTANICAL_PALETTE[idx % BOTANICAL_PALETTE.length] }}
                    />
                    <h3 className="font-display text-base font-bold text-foreground">{z.zone}</h3>
                  </div>
                  <SimulatedBadge />
                </div>

                {/* Soil Moisture Featured Bar */}
                <SliderProgressBar
                  label="Soil Moisture"
                  valueText={`${z.soilMoisture}%`}
                  percent={z.soilMoisture}
                  color="#0284c7"
                />

                {/* Clean Individual Metric Tiles inside Zone Card */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-2xl bg-[#F4F5F2] p-3">
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Thermometer className="h-3 w-3 text-orange-500" />
                      <span>Temp</span>
                    </div>
                    <p className="mt-1 font-display text-base font-bold text-foreground tabular-nums">
                      {z.temp}{tempSuffix}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#F4F5F2] p-3">
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Droplets className="h-3 w-3 text-sky-600" />
                      <span>Humidity</span>
                    </div>
                    <p className="mt-1 font-display text-base font-bold text-foreground tabular-nums">
                      {z.humidityPct}%
                    </p>
                  </div>

                  <div className="rounded-2xl bg-[#F4F5F2] p-3">
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Wind className="h-3 w-3 text-emerald-700" />
                      <span>Air</span>
                    </div>
                    <p className="mt-1 font-display text-sm font-bold text-foreground tabular-nums">
                      {z.airQualityPpm} <span className="text-[10px] font-normal text-muted-foreground">ppm</span>
                    </p>
                  </div>
                </div>

                {z.gasEnabled ? (
                  <div className="flex items-center justify-between rounded-2xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-amber-900">
                      <Flame className="h-3.5 w-3.5 text-amber-600" /> Smoke &amp; Gas Safety
                    </span>
                    <span className="font-display font-bold text-emerald-800 tabular-nums">
                      Safe · {z.gasPpm} ppm
                    </span>
                  </div>
                ) : null}
              </SpotlightCard>
            ))}
          </div>
        </div>
      ) : null}

      {/* SECTION 3: FARMER KYC CARD (Only if filled during registration) */}
      {hasProfileInfo && profile ? (
        <SpotlightCard className="p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              {profile.farmerPhotoDataUrl ? (
                <img
                  src={profile.farmerPhotoDataUrl}
                  alt={profile.fullName || 'Farmer'}
                  className="h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-emerald-700/25"
                />
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#14532D] font-display text-sm font-bold text-white">
                  {(profile.fullName || farm.name).slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <p className="flex items-center gap-1.5 font-display text-base font-bold text-foreground">
                  <IdCard className="h-4 w-4 text-primary" />
                  {profile.fullName || 'Registered Farmer'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {[profile.mobileNumber, profile.village].filter(Boolean).join(' · ') || 'Verified Farm Profile'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {maskedAadhaar ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 font-semibold text-emerald-800 ring-1 ring-emerald-200/80 tabular-nums">
                  <ShieldCheck className="h-3.5 w-3.5" /> Aadhaar: {maskedAadhaar}
                </span>
              ) : null}
              {profile.pmKisanId ? (
                <span className="rounded-full bg-[#F4F5F2] px-3 py-1.5 font-semibold text-foreground tabular-nums">
                  PM-KISAN: {profile.pmKisanId}
                </span>
              ) : null}
              {profile.kccNumber ? (
                <span className="rounded-full bg-[#F4F5F2] px-3 py-1.5 font-semibold text-foreground tabular-nums">
                  KCC: {profile.kccNumber}
                </span>
              ) : null}
              {profile.landRecordNumber ? (
                <span className="rounded-full bg-[#F4F5F2] px-3 py-1.5 font-semibold text-foreground tabular-nums">
                  7-12 / Khasra: {profile.landRecordNumber}
                </span>
              ) : null}
              {profile.soilHealthCardId ? (
                <span className="rounded-full bg-[#F4F5F2] px-3 py-1.5 font-semibold text-foreground tabular-nums">
                  Soil Card: {profile.soilHealthCardId}
                </span>
              ) : null}
            </div>
          </div>
        </SpotlightCard>
      ) : null}

      {/* SECTION 4: INDIVIDUAL FIELD CONDITION CHARTS (Clean farmer labels, zero hardware jargon) */}
      {!compact && zoneMetrics.length > 0 ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Chart 1: Soil Moisture by Zone */}
          <SpotlightCard className="lg:col-span-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                <Droplets className="h-4 w-4 text-sky-600" /> Soil Moisture by Zone (%) <SimulatedBadge />
              </CardTitle>
              <CardDescription className="text-xs">
                Root-zone moisture comparison across your registered zones
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={zoneMetrics} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#EAEBE6" />
                    <XAxis dataKey="zone" tick={{ fontSize: 11, fill: '#5f6560' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 100]} width={40} tick={{ fontSize: 11, fill: '#5f6560' }} axisLine={false} tickLine={false} unit="%" />
                    <Tooltip content={<FrostedChartTooltip valueSuffix="%" />} />
                    <Bar dataKey="soilMoisture" name="Soil Moisture" radius={[10, 10, 0, 0]} maxBarSize={38}>
                      {zoneMetrics.map((entry, idx) => (
                        <Cell key={entry.zone} fill={BOTANICAL_PALETTE[idx % BOTANICAL_PALETTE.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </SpotlightCard>

          {/* Chart 2: Soil Moisture & Temperature Trend (24h) */}
          <SpotlightCard className="lg:col-span-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                <Thermometer className="h-4 w-4 text-orange-600" /> Soil Moisture &amp; Temperature (24h) <SimulatedBadge />
              </CardTitle>
              <CardDescription className="text-xs">
                Daily field microclimate trend across active zones
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DualWaveAreaChart
                data={hourlyTrend}
                xKey="time"
                primaryKey="soilMoisture"
                primaryLabel="Soil Moisture (%)"
                secondaryKey="temp"
                secondaryLabel={`Temperature (${tempSuffix})`}
                height={220}
              />
            </CardContent>
          </SpotlightCard>

          {/* Chart 3: Air Quality (+ Smoke Safety ONLY if enabled) */}
          <SpotlightCard className={cn(hasWaterAddons ? 'lg:col-span-6' : 'lg:col-span-12')}>
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                <Wind className="h-4 w-4 text-emerald-700" />
                {anyGasEnabled ? 'Air Quality & Smoke Safety (ppm)' : 'Field Air Quality Trend (ppm)'} <SimulatedBadge />
              </CardTitle>
              <CardDescription className="text-xs">
                {anyGasEnabled
                  ? 'Ambient field air quality and smoke/gas safety monitoring'
                  : 'Ambient air quality across your registered zones'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {anyGasEnabled ? (
                <DualWaveAreaChart
                  data={hourlyTrend}
                  xKey="time"
                  primaryKey="airQuality"
                  primaryLabel="Air Quality (ppm)"
                  secondaryKey="gasLevel"
                  secondaryLabel="Smoke & Gas (ppm)"
                  valueSuffix=" ppm"
                  height={210}
                />
              ) : (
                <PeakSplineAreaChart
                  data={hourlyTrend}
                  xKey="time"
                  yKey="airQuality"
                  seriesLabel="Air Quality"
                  valueSuffix=" ppm"
                  strokeColor="#15803d"
                  height={210}
                />
              )}
            </CardContent>
          </SpotlightCard>

          {/* Chart 4: Water Quality (ONLY if optional water add-ons enabled) */}
          {hasWaterAddons ? (
            <SpotlightCard className="lg:col-span-6">
              <CardHeader className="pb-2">
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  <Gauge className="h-4 w-4 text-indigo-600" /> Irrigation Water Quality <SimulatedBadge />
                </CardTitle>
                <CardDescription className="text-xs">
                  Example trend for your enabled water quality monitors
                </CardDescription>
              </CardHeader>
              <CardContent>
                {hw.mainNode.tds ? (
                  <PeakSplineAreaChart
                    data={waterQualityTrend}
                    xKey="time"
                    yKey="purity"
                    seriesLabel="Water Purity"
                    valueSuffix=" ppm"
                    strokeColor="#4f46e5"
                    height={210}
                  />
                ) : hw.mainNode.turbidity ? (
                  <PeakSplineAreaChart
                    data={waterQualityTrend}
                    xKey="time"
                    yKey="clarity"
                    seriesLabel="Water Clarity"
                    valueSuffix=" NTU"
                    strokeColor="#0284c7"
                    height={210}
                  />
                ) : (
                  <PeakSplineAreaChart
                    data={waterQualityTrend}
                    xKey="time"
                    yKey="ph"
                    seriesLabel="Water pH"
                    valueSuffix=" pH"
                    strokeColor="#16a34a"
                    height={210}
                  />
                )}
              </CardContent>
            </SpotlightCard>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
