import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CloudSun, Droplets, Radio, Settings2, Thermometer } from 'lucide-react';
import type { FarmWeatherBundle } from '@/services/weatherService';
import type { TempUnit } from '@/types/iotrex';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FrostedChartTooltip, PeakSplineAreaChart } from '@/components/charts/FarmCharts';

export interface LiveSensorPoint {
  time: string;
  soilMoisturePct?: number;
  temperatureC?: number;
  humidityPct?: number;
}

interface SensorTelemetryChartsProps {
  zoneName: string;
  cropName: string;
  hasZoneSensor: boolean;
  sensorsConnectedOnFarm: boolean;
  liveSensorReadings?: LiveSensorPoint[];
  weather: FarmWeatherBundle | null;
  tempUnit: TempUnit;
  compact?: boolean;
}

/**
 * Interactive Recharts suite strictly backed by real observations (ZERO synthetic or demo values).
 * - Weather charts always use real live Open-Meteo 24h observations for the farm's coordinates.
 * - Sensor soil-moisture chart renders ONLY when actual `liveSensorReadings` are received from a connected zone sensor.
 */
export function SensorTelemetryCharts({
  zoneName,
  cropName,
  hasZoneSensor,
  sensorsConnectedOnFarm,
  liveSensorReadings = [],
  weather,
  tempUnit,
  compact = false,
}: SensorTelemetryChartsProps) {
  const convertTemp = (c: number) =>
    tempUnit === 'F' ? Math.round(((c * 9) / 5 + 32) * 10) / 10 : Math.round(c * 10) / 10;

  const tempLabel = tempUnit === 'F' ? '°F' : '°C';
  const cropHeatThresholdC = cropName.toLowerCase().includes('wheat') ? 31 : 34;
  const thresholdDisplay = convertTemp(cropHeatThresholdC);

  const weatherSeries = useMemo(() => {
    if (!weather?.hourly24h?.length) return [];
    const toUnit = (c: number) =>
      tempUnit === 'F' ? Math.round(((c * 9) / 5 + 32) * 10) / 10 : Math.round(c * 10) / 10;
    return weather.hourly24h
      .filter((_, i) => i % 2 === 0)
      .slice(0, 12)
      .map((pt) => ({
        time: pt.label,
        temp: toUnit(pt.temperatureC),
        humidity: Math.round(pt.humidityPct),
        rainChance: Math.round(pt.precipProbabilityPct),
        rainMm: Number(pt.precipMm.toFixed(1)),
      }));
  }, [weather, tempUnit]);

  const hasLiveSensorPoints = hasZoneSensor && liveSensorReadings.length > 0;
  const chartHeight = compact ? 185 : 220;

  if (!weatherSeries.length && !hasLiveSensorPoints) {
    return (
      <div className="rounded-2xl border border-border/80 bg-card p-6 text-center text-sm text-muted-foreground">
        Loading live local weather trends for {zoneName}…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-display text-base font-semibold text-foreground">
              {hasLiveSensorPoints ? `${zoneName} — Live Sensor & Climate Trends` : `${zoneName} — Live Weather Trends`}
            </h3>
            {hasLiveSensorPoints ? (
              <Badge variant="outline" className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800">
                <Radio className="h-3 w-3 animate-pulse" /> Live Sensor Data
              </Badge>
            ) : (
              <Badge variant="outline" className="gap-1 border-stone-200 bg-stone-50 text-stone-700">
                <CloudSun className="h-3 w-3" /> Live Local Weather
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {hasLiveSensorPoints
              ? `Real-time readings reported by the connected sensor in ${zoneName}.`
              : sensorsConnectedOnFarm
                ? `No live sensor readings have arrived for ${zoneName} yet. Showing live local weather observations.`
                : 'No farm sensors connected. Showing live 24-hour weather observations for your farm coordinates.'}
          </p>
        </div>

        {!hasLiveSensorPoints ? (
          <Button variant="outline" size="sm" asChild>
            <Link to="/settings">
              <Settings2 className="mr-1.5 h-3.5 w-3.5" />
              {sensorsConnectedOnFarm ? 'Manage Sensors' : 'Connect Optional Sensors'}
            </Link>
          </Button>
        ) : null}
      </div>

      {/* Multi-Chart Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* CHART 1: Real Live Sensor Soil Moisture (if available) OR Real Live Rain Probability */}
        <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-2xs transition-shadow hover:shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
                <Droplets className="h-4 w-4" />
              </div>
              <div>
                <p className="text-xs font-semibold text-foreground">
                  {hasLiveSensorPoints ? 'Soil Moisture (Live Sensor)' : 'Rain Probability Outlook (24h)'}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {hasLiveSensorPoints ? 'Measured root-zone moisture (%)' : 'Live hourly precipitation likelihood'}
                </p>
              </div>
            </div>
            <span className="font-mono text-sm font-bold text-sky-700 tabular-nums">
              {hasLiveSensorPoints
                ? `${liveSensorReadings[liveSensorReadings.length - 1]?.soilMoisturePct ?? '—'}%`
                : `${Math.max(...weatherSeries.map((d) => d.rainChance))}% peak`}
            </span>
          </div>

          {hasLiveSensorPoints ? (
            <div style={{ height: chartHeight }} className="w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={liveSensorReadings} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                  <defs>
                    <linearGradient id="moistureGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0284c7" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#0284c7" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 4" stroke="#EAEBE6" vertical={false} />
                  <XAxis dataKey="time" tick={{ fontSize: 10, fill: '#5f6560' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#5f6560' }} axisLine={false} tickLine={false} unit="%" />
                  <Tooltip content={<FrostedChartTooltip valueSuffix="%" />} />
                  <ReferenceLine y={30} stroke="#f97316" strokeDasharray="4 4" label={{ value: 'Dry limit', fontSize: 10, fill: '#c2410c', position: 'insideBottomRight' }} />
                  <Area
                    type="monotone"
                    dataKey="soilMoisturePct"
                    name="Soil Moisture"
                    stroke="#0284c7"
                    strokeWidth={2.5}
                    fill="url(#moistureGrad)"
                    dot={{ r: 3.5, fill: '#ffffff', stroke: '#0284c7', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <PeakSplineAreaChart
              data={weatherSeries}
              xKey="time"
              yKey="rainChance"
              seriesLabel="Rain Probability"
              valueSuffix="%"
              strokeColor="#0284c7"
              height={chartHeight}
            />
          )}
        </div>

        {/* CHART 2: Real Live Temperature & Relative Humidity Composed Chart */}
        <div className="rounded-3xl border border-[#EAEBE6] bg-white p-5 shadow-[0_2px_16px_-6px_rgba(20,30,22,0.06)] transition-all hover:shadow-md">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                <Thermometer className="h-4 w-4" />
              </div>
              <div>
                <p className="text-xs font-semibold text-foreground">Temperature &amp; Relative Humidity (24h)</p>
                <p className="text-[11px] text-muted-foreground">
                  Crop heat alert line at {thresholdDisplay}
                  {tempLabel} ({cropName})
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
                <span className="h-2 w-2 rounded-full bg-orange-600" /> Temp
              </span>
              <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
                <span className="h-2 w-2 rounded-full bg-emerald-700" /> Humidity
              </span>
            </div>
          </div>

          <div style={{ height: chartHeight }} className="w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={weatherSeries} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                <defs>
                  <linearGradient id="tempGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ea580c" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#ea580c" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 4" stroke="#EAEBE6" vertical={false} />
                <XAxis dataKey="time" tick={{ fontSize: 10, fill: '#5f6560' }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="left" tick={{ fontSize: 10, fill: '#5f6560' }} axisLine={false} tickLine={false} unit={tempLabel} />
                <YAxis yAxisId="right" orientation="right" domain={[0, 100]} tick={{ fontSize: 10, fill: '#5f6560' }} axisLine={false} tickLine={false} unit="%" />
                <Tooltip content={<FrostedChartTooltip />} />
                <ReferenceLine
                  yAxisId="left"
                  y={thresholdDisplay}
                  stroke="#dc2626"
                  strokeDasharray="4 4"
                  label={{ value: 'Heat limit', fontSize: 10, fill: '#dc2626', position: 'insideTopRight' }}
                />
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="temp"
                  name={`Temperature (${tempLabel})`}
                  stroke="#ea580c"
                  strokeWidth={2.5}
                  fill="url(#tempGrad)"
                  dot={{ r: 3.5, fill: '#ffffff', stroke: '#ea580c', strokeWidth: 2 }}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="humidity"
                  name="Humidity (%)"
                  stroke="#15803d"
                  strokeWidth={2.2}
                  dot={{ r: 3, fill: '#ffffff', stroke: '#15803d', strokeWidth: 1.8 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
