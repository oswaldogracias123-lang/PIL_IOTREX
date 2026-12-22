import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CloudRain,
  CloudSun,
  Droplets,
  RefreshCw,
  Thermometer,
  Wind,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { MetricCard } from '@/components/common/MetricCard';
import { ClassificationBadge } from '@/components/common/StatusBadge';
import { DataFreshness } from '@/components/common/DataFreshness';
import { UncertaintyBanner } from '@/components/common/UncertaintyBanner';
import { ErrorState, LoadingSkeleton } from '@/components/common/States';
import { useFarmContext } from '@/context/FarmContext';
import {
  convertTempValue,
  fetchFarmWeather,
  formatTemperature,
} from '@/services/weatherService';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export function WeatherIntelligencePage() {
  const { activeFarm, tempUnit } = useFarmContext();
  const [forceTick, setForceTick] = useState(0);

  const lng = activeFarm?.centroid[0] ?? 73.8136;
  const lat = activeFarm?.centroid[1] ?? 20.0109;
  const farmId = activeFarm?.id ?? 'default';

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['farm-weather', farmId, lat, lng, forceTick],
    queryFn: () => fetchFarmWeather(farmId, lat, lng, forceTick > 0),
    staleTime: 15 * 60 * 1000,
    retry: 1,
  });

  const handleManualRefresh = () => {
    setForceTick((n) => n + 1);
    refetch();
  };

  const chartData = (data?.hourly24h ?? []).map((pt) => ({
    label: pt.label,
    temp: convertTempValue(pt.temperatureC, tempUnit),
    precipProb: pt.precipProbabilityPct,
    humidity: pt.humidityPct,
  }));

  const updatedLabel = data
    ? new Date(data.retrievedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'Unavailable';

  return (
    <div className="space-y-6">
      <PageHeader
        pageNumber="08"
        title="Weather Intelligence"
        description="Coordinate-scoped Open-Meteo forecasts, 15-minute response caching, and transparent environmental risk signals."
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: 'Soil & Environment' }, { label: 'Weather Intelligence' }]}
        badges={
          <>
            <ClassificationBadge classification="REAL" label="OPEN-METEO LIVE API" />
            <DataFreshness
              source="Open-Meteo"
              status={
                isError
                  ? 'unavailable'
                  : data?.isStaleFallback
                    ? 'stale'
                    : data
                      ? 'updated'
                      : 'delayed'
              }
              detail={
                data
                  ? `${updatedLabel}${data.fromCache ? ' (cached)' : ''}`
                  : isLoading
                    ? 'Fetching...'
                    : 'Offline'
              }
            />
          </>
        }
        actions={
          <Button size="sm" variant="outline" onClick={handleManualRefresh} disabled={isFetching}>
            <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', isFetching && 'animate-spin')} />
            Refresh Forecast
          </Button>
        }
      />

      {data?.isStaleFallback ? (
        <UncertaintyBanner code="weather_unavailable" onAction={handleManualRefresh} />
      ) : null}

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : isError || !data ? (
        <ErrorState
          title="Weather provider unreachable"
          description={
            error instanceof Error
              ? `${error.message}. Cached weather is not yet stored for this farm.`
              : 'Unable to reach Open-Meteo right now.'
          }
          onRetry={handleManualRefresh}
        />
      ) : (
        <>
          {/* Current Weather Metrics */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              title="Temperature"
              value={formatTemperature(data.current.temperatureC, tempUnit)}
              subtitle={`Feels like ${formatTemperature(data.current.apparentTempC, tempUnit)} · ${data.current.condition}`}
              icon={Thermometer}
            />
            <MetricCard
              title="Relative Humidity"
              value={`${data.current.humidityPct}%`}
              subtitle={`Cloud cover: ${data.current.cloudCoverPct}%`}
              icon={Droplets}
            />
            <MetricCard
              title="Precipitation"
              value={`${data.current.precipitationMm.toFixed(1)} mm`}
              subtitle={`Today max rain prob: ${data.daily7d[0]?.precipProbMaxPct ?? 0}%`}
              icon={CloudRain}
            />
            <MetricCard
              title="Wind Speed"
              value={`${data.current.windSpeedKmh.toFixed(1)} km/h`}
              subtitle={`Direction: ${data.current.windDirectionDeg}° · Coords: ${data.latitude.toFixed(3)}, ${data.longitude.toFixed(3)}`}
              icon={Wind}
            />
          </div>

          {/* 24-Hour Recharts Forecast */}
          <Card className="border-border/80">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CloudSun className="h-4 w-4 text-primary" /> 24-Hour Temperature (°{tempUnit}) &amp; Rain Probability (%)
              </CardTitle>
              <CardDescription>
                Source: Open-Meteo for {activeFarm?.name ?? 'Active Farm'} ({data.latitude.toFixed(4)}°N, {data.longitude.toFixed(4)}°E)
              </CardDescription>
            </CardHeader>
            <CardContent className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e5df" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis yAxisId="temp" tick={{ fontSize: 11 }} unit={`°${tempUnit}`} />
                  <YAxis yAxisId="prob" orientation="right" domain={[0, 100]} tick={{ fontSize: 11 }} unit="%" />
                  <Tooltip />
                  <Bar
                    yAxisId="prob"
                    dataKey="precipProb"
                    name="Rain Probability (%)"
                    fill="#93c5fd"
                    radius={[4, 4, 0, 0]}
                    barSize={14}
                  />
                  <Area
                    yAxisId="temp"
                    type="monotone"
                    dataKey="temp"
                    name={`Temperature (°${tempUnit})`}
                    stroke="#14532d"
                    fill="#dcfce7"
                    strokeWidth={2}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          {/* Weather Risk Intelligence Context + 7-Day Forecast */}
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-5 border-border/80">
              <CardHeader>
                <CardTitle className="text-base">Weather Risk Context</CardTitle>
                <CardDescription>
                  Environmental risk signals derived from forecast data — never presented as confirmed disease.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.riskSignals.map((sig) => (
                  <div key={sig.id} className="rounded-lg border border-border/80 bg-background p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{sig.title}</span>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase',
                          sig.level === 'elevated'
                            ? 'bg-orange-100 text-orange-800'
                            : sig.level === 'moderate'
                              ? 'bg-yellow-100 text-yellow-800'
                              : 'bg-emerald-50 text-emerald-800'
                        )}
                      >
                        {sig.level}
                      </span>
                    </div>
                    <p className="mt-1 text-muted-foreground">{sig.rationale}</p>
                    <p className="mt-1 font-medium text-primary">{sig.guidance}</p>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="lg:col-span-7 border-border/80">
              <CardHeader>
                <CardTitle className="text-base">7-Day Daily Forecast</CardTitle>
                <CardDescription>Daily temperature range, precipitation volume, probability &amp; peak wind.</CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th className="pb-2 font-medium">Date</th>
                      <th className="pb-2 font-medium">Condition</th>
                      <th className="pb-2 font-medium">Min / Max</th>
                      <th className="pb-2 font-medium">Rain</th>
                      <th className="pb-2 font-medium">Max Wind</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 font-mono tabular-nums">
                    {data.daily7d.map((day) => (
                      <tr key={day.date}>
                        <td className="py-2.5 font-medium">{day.date}</td>
                        <td className="py-2.5 font-sans">{day.condition}</td>
                        <td className="py-2.5">
                          {formatTemperature(day.tempMinC, tempUnit)} /{' '}
                          <strong>{formatTemperature(day.tempMaxC, tempUnit)}</strong>
                        </td>
                        <td className="py-2.5">
                          {day.precipSumMm.toFixed(1)} mm ({day.precipProbMaxPct}%)
                        </td>
                        <td className="py-2.5">{day.windMaxKmh.toFixed(0)} km/h</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
