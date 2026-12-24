import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { dateLocale } from '@/lib/languages';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  CloudSun,
  Compass,
  Droplets,
  Map,
  MapPin,
  Plus,
  Sparkles,
  Sprout,
  Thermometer,
  TrendingUp,
  Wallet,
  Wind,
} from 'lucide-react';
import { useFarmContext } from '@/context/FarmContext';
import { useOperations } from '@/context/OperationsContext';
import { useAuth } from '@/context/AuthContext';
import { fetchFarmWeather, type FarmWeatherBundle } from '@/services/weatherService';
import { OtherCurrencyNote } from '@/components/common/OtherCurrencyNote';
import { areaStateLabel } from '@/lib/farmerCopy';
import { inCurrency } from '@/lib/records';
import { BOTANICAL_PALETTE, SegmentedRadialFanGauge, SliderProgressBar } from '@/components/charts/Gauges';
import {
  BotanicalDonutChart,
  DualWaveAreaChart,
  FarmHardwareNodesPanel,
  PeakSplineAreaChart,
  SensorTelemetryCharts,
} from '@/components/charts/LazyCharts';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  BlurText,
  CountUpNumber,
  PageReveal,
  PillStatRow,
  Shimmer,
  SpotlightCard,
} from '@/components/ui/craft';
import { cn } from '@/lib/utils';

export function DashboardPage() {
  const { t, i18n } = useTranslation();
  const { activeFarm, activeFarms, formatArea, areaUnit, tempUnit, setTempUnit, currency, sensorMode } = useFarmContext();
  const { activities, irrigations, expenses, sales, harvests } = useOperations();
  const { user } = useAuth();
  const [weather, setWeather] = useState<FarmWeatherBundle | null>(null);
  const [weatherStatus, setWeatherStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  const farm = activeFarm ?? activeFarms[0] ?? null;

  useEffect(() => {
    if (!farm) return;
    let cancelled = false;
    setWeatherStatus('loading');
    // The weather of the farm that was open before must not be shown for this one.
    setWeather((shown) => (shown?.farmId === farm.id ? shown : null));
    fetchFarmWeather(farm.id, farm.centroid[1], farm.centroid[0])
      .then((res) => {
        if (!cancelled) {
          setWeather(res);
          setWeatherStatus('ready');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWeather(null);
          setWeatherStatus('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [farm]);

  const farmActivities = useMemo(
    () => (farm ? activities.filter((a) => a.farmId === farm.id) : []),
    [activities, farm]
  );

  const farmIrrigations = useMemo(
    () => (farm ? irrigations.filter((i) => i.farmId === farm.id) : []),
    [irrigations, farm]
  );

  const farmExpenses = useMemo(
    () => (farm ? inCurrency(expenses.filter((e) => e.farmId === farm.id), currency) : []),
    [expenses, farm, currency]
  );

  const farmSales = useMemo(
    () => (farm ? inCurrency(sales.filter((s) => s.farmId === farm.id), currency) : []),
    [sales, farm, currency]
  );
  const notCounted = [...expenses, ...sales].filter((r) => r.farmId === farm?.id && r.currency !== currency).length;

  const farmHarvests = useMemo(
    () => (farm ? harvests.filter((h) => h.farmId === farm.id) : []),
    [harvests, farm]
  );

  const completedTasksCount = useMemo(
    () => farmActivities.length + farmIrrigations.filter((i) => i.status === 'completed').length,
    [farmActivities, farmIrrigations]
  );

  const pendingTasksCount = useMemo(
    () => farmIrrigations.filter((i) => i.status === 'scheduled').length,
    [farmIrrigations]
  );

  const farmExpenseTotal = useMemo(
    () => farmExpenses.reduce((s, e) => s + e.amount, 0),
    [farmExpenses]
  );

  const farmRevenueTotal = useMemo(
    () => farmSales.reduce((sum, s) => sum + s.revenue, 0),
    [farmSales]
  );

  // Soilless Dual-Wave Cost & Revenue timeline grouped by date/month
  const financeTimelineData = useMemo(() => {
    const map: Record<string, { period: string; revenue: number; cost: number }> = {};
    farmExpenses.forEach((e) => {
      const key = e.date.slice(0, 7) || e.date;
      if (!map[key]) map[key] = { period: key, revenue: 0, cost: 0 };
      map[key].cost += e.amount;
    });
    farmSales.forEach((s) => {
      const key = s.saleDate.slice(0, 7) || s.saleDate;
      if (!map[key]) map[key] = { period: key, revenue: 0, cost: 0 };
      map[key].revenue += s.revenue;
    });
    return Object.values(map).sort((a, b) => a.period.localeCompare(b.period));
  }, [farmExpenses, farmSales]);

  // FarmVista Harvest Yield spline series (or Irrigation water trend if no harvests yet)
  const yieldSplineData = useMemo(() => {
    if (farmHarvests.length > 0) {
      return farmHarvests
        .slice()
        .sort((a, b) => a.harvestDate.localeCompare(b.harvestDate))
        .map((h) => ({ date: h.harvestDate.slice(5), value: h.quantityKg }));
    }
    return farmIrrigations
      .filter((i) => i.status === 'completed')
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((i) => ({ date: i.date.slice(5), value: i.waterLiters }));
  }, [farmHarvests, farmIrrigations]);

  // Soilless Botanical Donut: Crop Area Share across registered zones
  const cropAreaShare = useMemo(() => {
    if (!farm) return [];
    const map: Record<string, number> = {};
    farm.sections.forEach((z) => {
      const key = z.cropName || 'Unassigned';
      map[key] = (map[key] ?? 0) + z.areaAcres * (areaUnit === 'hectares' ? 0.404686 : 1);
    });
    return Object.entries(map).map(([name, value], idx) => ({
      name,
      value: Number(value.toFixed(2)),
      color: BOTANICAL_PALETTE[idx % BOTANICAL_PALETTE.length],
    }));
  }, [farm, areaUnit]);

  const firstName =
    ((user?.user_metadata?.full_name as string | undefined) || user?.email?.split('@')[0] || 'Farmer').split(/\s+/)[0];

  const todayFormatted = useMemo(
    () =>
      new Date().toLocaleDateString(dateLocale(i18n.language), {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    [i18n.language]
  );

  if (!farm) {
    return (
      <PageReveal>
        <SpotlightCard className="bg-editorial-dots p-12 text-center">
          <div className="mx-auto flex max-w-md flex-col items-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#14532D] to-[#16A34A] text-white shadow-md">
              <Compass className="h-7 w-7" />
            </div>
            <h1 className="mt-5 font-display text-2xl font-bold tracking-tight">
              <BlurText text={t('dashboard.welcomeTitle', { name: firstName })} />
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {t('dashboard.welcomeSubtitle')}
            </p>
            <Button asChild className="mt-6 rounded-full bg-[#14532D] px-6 shadow-sm hover:bg-[#166534]">
              <Link to="/register-farm">
                <Plus className="mr-2 h-4 w-4" /> {t('dashboard.registerFirstFarm')}
              </Link>
            </Button>
          </div>
        </SpotlightCard>
      </PageReveal>
    );
  }

  const attentionZones = farm.sections.filter((s) => s.areaState === 'ORANGE' || s.areaState === 'RED');
  const watchZones = farm.sections.filter((s) => s.areaState === 'YELLOW');
  const healthyZones = farm.sections.filter((s) => s.areaState === 'GREEN');
  const unassessedZones = farm.sections.filter((s) => s.areaState === 'GREY');

  // FarmVista 24-Bar Radial Fan segments
  const fanSegments = [
    { label: t('dashboard.healthy'), value: healthyZones.length, color: '#16A34A' },
    { label: t('dashboard.watch'), value: watchZones.length, color: '#7C3AED' },
    { label: t('dashboard.needsCheck'), value: attentionZones.length, color: '#EA580C' },
    ...(unassessedZones.length > 0
      ? [{ label: t('dashboard.newZone'), value: unassessedZones.length, color: '#0EA5E9' }]
      : []),
  ];

  const netBalance = farmRevenueTotal - farmExpenseTotal;
  const formattedBalance = `${netBalance < 0 ? '-' : ''}${currency} ${Math.abs(netBalance).toLocaleString()}`;
  const formatTemp = (c: number) => (tempUnit === 'F' ? `${Math.round((c * 9) / 5 + 32)}°F` : `${Math.round(c)}°C`);
  const todayForecast = weather?.daily7d?.[0];

  const zoneScorePct = (state: string) =>
    state === 'GREEN' ? 92 : state === 'YELLOW' ? 68 : state === 'ORANGE' ? 44 : state === 'RED' ? 24 : 0;
  const zoneColor = (state: string) =>
    state === 'GREEN' ? '#16A34A' : state === 'YELLOW' ? '#EAB308' : state === 'ORANGE' ? '#EA580C' : state === 'RED' ? '#DC2626' : '#94A3B8';

  return (
    <PageReveal className="space-y-5">
      {/* FarmVista × Emura Editorial Greeting & Task Pill Strip */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-[30px]">
            <BlurText text={t('dashboard.greeting', { name: firstName })} />
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {farm.name}
            {farm.district ? ` · ${farm.district}` : ''}
            {farm.state ? `, ${farm.state}` : ''} —{' '}
            {attentionZones.length > 0
              ? t('dashboard.zonesNeedCheck', { count: attentionZones.length })
              : unassessedZones.length > 0
                ? t('dashboard.zonesNotAssessed', { count: unassessedZones.length })
                : t('dashboard.operationsSmooth')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center rounded-full border border-[#EAEBE6] bg-white p-1 shadow-[0_2px_10px_-4px_rgba(20,30,22,0.06)]">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#16A34A] px-3.5 py-1.5 text-xs font-semibold text-white">
              {t('dashboard.completed')} <span className="tabular-nums">{completedTasksCount}</span>
            </span>
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-muted-foreground">
              {t('dashboard.scheduled')} <span className="tabular-nums text-foreground">{pendingTasksCount}</span>
            </span>
          </div>

          <Shimmer className="rounded-full">
            <Button
              asChild
              className="h-9 rounded-full bg-[#14532D] px-4 text-xs font-semibold text-white shadow-sm hover:bg-[#166534]"
            >
              <Link to="/farms">
                <Map className="mr-1.5 h-3.5 w-3.5" /> {t('dashboard.openFarmMap')}
              </Link>
            </Button>
          </Shimmer>
        </div>
      </div>

      {/* ROW 1: FarmVista Weather + 24-Bar Radial Fan Gauge + Emura Pastel AI Assistant */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 1. FarmVista Weather Bento Tile (4 cols) with Location Pill & Inline °C/°F Toggle */}
        <SpotlightCard className="p-5 lg:col-span-4">
          <div className="flex h-full flex-col justify-between gap-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#16A34A] px-3 py-1 text-[11px] font-semibold text-white shadow-2xs">
                <MapPin className="h-3 w-3" />
                {farm.district || farm.name}
              </span>
              <div className="inline-flex rounded-full border border-[#EAEBE6] bg-[#F4F5F2] p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setTempUnit('C')}
                  className={cn(
                    'rounded-full px-2.5 py-0.5 transition-colors',
                    tempUnit === 'C' ? 'bg-[#14532D] text-white shadow-2xs' : 'text-muted-foreground'
                  )}
                >
                  °C
                </button>
                <button
                  type="button"
                  onClick={() => setTempUnit('F')}
                  className={cn(
                    'rounded-full px-2.5 py-0.5 transition-colors',
                    tempUnit === 'F' ? 'bg-[#14532D] text-white shadow-2xs' : 'text-muted-foreground'
                  )}
                >
                  °F
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-medium text-muted-foreground">{todayFormatted}</p>
                <div className="mt-1.5 flex items-center gap-2.5">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-500 ring-1 ring-amber-200/70">
                    <CloudSun className="h-6 w-6" />
                  </div>
                  <div>
                    <p className="font-display text-3xl font-bold tracking-tight text-foreground tabular-nums">
                      {weather?.current ? formatTemp(weather.current.temperatureC) : '—'}
                    </p>
                    <p className="text-[11px] font-medium text-muted-foreground">
                      {weather?.current?.condition ??
                        (weatherStatus === 'error' ? t('dashboard.weatherUnavailable') : t('dashboard.loading'))}
                    </p>
                  </div>
                </div>
              </div>

              <div className="w-full space-y-1.5 sm:w-[165px]">
                <PillStatRow
                  icon={Thermometer}
                  label={t('dashboard.highLow')}
                  value={
                    todayForecast
                      ? `${formatTemp(todayForecast.tempMaxC)} / ${formatTemp(todayForecast.tempMinC)}`
                      : '—'
                  }
                />
                <PillStatRow
                  icon={Wind}
                  label={t('dashboard.wind')}
                  value={weather?.current ? `${Math.round(weather.current.windSpeedKmh)} km/h` : '—'}
                />
                <PillStatRow
                  icon={Droplets}
                  label={t('dashboard.humidity')}
                  value={weather?.current ? `${weather.current.humidityPct}%` : '—'}
                />
              </div>
            </div>
          </div>
        </SpotlightCard>

        {/* 2. FarmVista 24-Bar Segmented Radial Fan Gauge (4 cols) */}
        <SpotlightCard className="p-5 lg:col-span-4">
          <div className="flex h-full flex-col justify-between">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-foreground">{t('dashboard.zoneOverviewTitle')}</h2>
                <p className="text-xs text-muted-foreground">{t('dashboard.zoneOverviewSubtitle')}</p>
              </div>
              <Button variant="ghost" size="sm" asChild className="h-7 rounded-full px-2.5 text-xs">
                <Link to="/farms">
                  {t('dashboard.mapLink')} <ArrowRight className="ml-1 h-3 w-3" />
                </Link>
              </Button>
            </div>

            <div className="mt-2">
              <SegmentedRadialFanGauge
                segments={fanSegments}
                totalValue={farm.sections.length}
                totalLabel={t('dashboard.activeZonesLabel')}
                emptyMessage={t('dashboard.addZonesMsg')}
              />
            </div>
          </div>
        </SpotlightCard>

        {/* 3. Emura Warm Pastel Peach-to-Mint AI Assistant Card (4 cols) */}
        <div className="surface-ai-pastel flex flex-col justify-between rounded-3xl p-5 shadow-[0_2px_16px_-6px_rgba(20,30,22,0.06)] lg:col-span-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-display text-base font-bold text-foreground">
                <Sparkles className="h-4 w-4 text-[#14532D]" /> {t('dashboard.aiAssistantTitle')}
              </span>
              <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-semibold text-[#14532D] ring-1 ring-emerald-800/10">
                {t('dashboard.cropDoctorBadge')}
              </span>
            </div>

            <div className="flex justify-end">
              <span className="rounded-2xl rounded-tr-sm bg-[#16A34A] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs">
                {t('dashboard.aiPrompt', { farm: farm.name })}
              </span>
            </div>

            <div className="rounded-2xl border border-[#EAEBE6] bg-white/90 p-3.5 text-xs leading-relaxed text-foreground shadow-2xs backdrop-blur-xs">
              <p className="font-semibold text-foreground">{t('dashboard.prioritiesHeading')}</p>
              <ul className="mt-2 space-y-1.5 text-muted-foreground">
                {attentionZones.length > 0 ? (
                  <li className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-500" />
                    <span>{t('dashboard.inspectZonePriority', { zone: attentionZones[0].name })}</span>
                  </li>
                ) : (
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>
                      {unassessedZones.length > 0
                        ? t('dashboard.zonesNotAssessed', { count: unassessedZones.length })
                        : t('dashboard.allZonesSteady')}
                    </span>
                  </li>
                )}
                {pendingTasksCount > 0 ? (
                  <li className="flex items-start gap-2">
                    <Droplets className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" />
                    <span>{t('dashboard.upcomingIrrigation', { count: pendingTasksCount })}</span>
                  </li>
                ) : (
                  <li className="flex items-start gap-2">
                    <Sprout className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>{t('dashboard.uploadLeafTip')}</span>
                  </li>
                )}
              </ul>
            </div>
          </div>

          <Button
            asChild
            className="mt-4 w-full justify-between rounded-full bg-white px-4 text-xs font-semibold text-foreground shadow-xs ring-1 ring-[#EAEBE6] hover:bg-[#14532D] hover:text-white"
          >
            <Link to="/intelligence?tab=doctor">
              <span>{t('dashboard.askCropDoctorCta')}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      <OtherCurrencyNote count={notCounted} />

      {/* ROW 2: Soilless Dual-Wave Cost & Revenue Chart + 2x2 Mini KPIs */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <SpotlightCard className="lg:col-span-8">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <TrendingUp className="h-4 w-4 text-primary" /> {t('dashboard.costRevenueTitle')} ({currency})
              </CardTitle>
              <CardDescription className="text-xs">{t('dashboard.costRevenueSubtitle')}</CardDescription>
            </div>
            <Button variant="outline" size="sm" className="h-8 rounded-full px-3 text-xs" asChild>
              <Link to="/finance">
                <Wallet className="mr-1.5 h-3.5 w-3.5" /> {t('dashboard.financeLedger')}
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <DualWaveAreaChart
              data={financeTimelineData}
              xKey="period"
              primaryKey="revenue"
              primaryLabel={t('dashboard.revenue')}
              secondaryKey="cost"
              secondaryLabel={t('dashboard.expenses')}
              valuePrefix={`${currency} `}
              height={220}
              emptyTitle={t('dashboard.noFinanceTitle')}
              emptySubtitle={t('dashboard.noFinanceSubtitle')}
              emptyAction={
                <Button size="sm" asChild className="rounded-full bg-[#16A34A] px-4 text-xs text-white hover:bg-[#14532D]">
                  <Link to="/finance">
                    <Plus className="mr-1 h-3.5 w-3.5" /> {t('dashboard.recordEntry')}
                  </Link>
                </Button>
              }
            />
          </CardContent>
        </SpotlightCard>

        {/* 2x2 Crisp White Mini KPI Grid (4 cols) */}
        <div className="grid grid-cols-2 gap-3.5 lg:col-span-4">
          <SpotlightCard className="flex flex-col justify-between p-4">
            <p className="text-xs font-medium text-muted-foreground">{t('dashboard.totalLandArea')}</p>
            <div>
              <p className="font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {formatArea(farm.areaAcres)}
              </p>
              <p className="mt-1 text-[11px] font-medium text-emerald-700">{t('dashboard.verifiedBoundary')}</p>
            </div>
          </SpotlightCard>

          <SpotlightCard className="flex flex-col justify-between p-4">
            <p className="text-xs font-medium text-muted-foreground">{t('dashboard.activeZones')}</p>
            <div>
              <p className="font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
                <CountUpNumber value={farm.sections.length} />
              </p>
              <p className="mt-1 text-[11px] font-medium text-emerald-700">
                {t('dashboard.healthyCount', { count: healthyZones.length })}
              </p>
            </div>
          </SpotlightCard>

          <SpotlightCard className="flex flex-col justify-between p-4">
            <p className="text-xs font-medium text-muted-foreground">{t('dashboard.fieldWork')}</p>
            <div>
              <p className="font-display text-2xl font-bold tracking-tight text-foreground tabular-nums">
                <CountUpNumber value={farmActivities.length} />
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">{t('dashboard.activitiesLogged')}</p>
            </div>
          </SpotlightCard>

          <SpotlightCard className="flex flex-col justify-between p-4">
            <p className="text-xs font-medium text-muted-foreground">{t('dashboard.seasonBalance')}</p>
            <div>
              <p
                className={cn(
                  'font-display text-xl font-bold tracking-tight tabular-nums',
                  netBalance < 0 ? 'text-orange-600' : 'text-[#14532D]'
                )}
              >
                {formattedBalance}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">{t('dashboard.netProfitLoss')}</p>
            </div>
          </SpotlightCard>
        </div>
      </div>

      {/* ROW 3: FarmVista Peak Spline Chart + Soilless Botanical Donut + Zone Slider Bars */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* FarmVista Peak Spline Area Chart (5 cols) */}
        <SpotlightCard className="lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              {farmHarvests.length > 0 ? t('dashboard.harvestYieldTitle') : t('dashboard.irrigationTrendTitle')}
            </CardTitle>
            <CardDescription className="text-xs">
              {farmHarvests.length > 0
                ? t('dashboard.harvestYieldSubtitle')
                : t('dashboard.irrigationTrendSubtitle')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PeakSplineAreaChart
              data={yieldSplineData}
              xKey="date"
              yKey="value"
              seriesLabel={
                farmHarvests.length > 0 ? t('dashboard.harvestYieldSeries') : t('dashboard.waterAppliedSeries')
              }
              valueSuffix={farmHarvests.length > 0 ? ' kg' : ' L'}
              height={210}
              emptyTitle={t('dashboard.noYieldTitle')}
              emptySubtitle={t('dashboard.noYieldSubtitle')}
              emptyAction={
                <Button size="sm" variant="outline" asChild className="rounded-full text-xs">
                  <Link to="/reports">{t('dashboard.openReports')}</Link>
                </Button>
              }
            />
          </CardContent>
        </SpotlightCard>

        {/* Soilless Thick 3-Tone Botanical Donut: Crop Area Share (4 cols) */}
        <SpotlightCard className="lg:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t('dashboard.cropAreaTitle')}</CardTitle>
            <CardDescription className="text-xs">{t('dashboard.cropAreaSubtitle')}</CardDescription>
          </CardHeader>
          <CardContent>
            <BotanicalDonutChart
              data={cropAreaShare}
              centerValue={formatArea(farm.areaAcres)}
              centerLabel={t('dashboard.totalArea')}
              valueSuffix={areaUnit === 'hectares' ? ' ha' : ' ac'}
              height={185}
              emptyTitle={t('dashboard.noZonesAssigned')}
              emptySubtitle={t('dashboard.noZonesAssignedSub')}
            />
          </CardContent>
        </SpotlightCard>

        {/* Soilless Slider-Dot Zone Health Progress + Recent Field Work (3 cols) */}
        <SpotlightCard className="lg:col-span-3">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">{t('dashboard.zoneHealthTasksTitle')}</CardTitle>
            <CardDescription className="text-xs">{t('dashboard.zoneHealthTasksSub')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {farm.sections.length === 0 ? (
              <p className="rounded-2xl bg-[#F4F5F2] p-3.5 text-xs text-muted-foreground">
                {t('dashboard.noZonesYet')}
              </p>
            ) : (
              <div className="space-y-3">
                {farm.sections.slice(0, 4).map((zone) => (
                  <SliderProgressBar
                    key={zone.id}
                    label={`${zone.name} · ${zone.cropName}`}
                    valueText={areaStateLabel(zone.areaState).label}
                    percent={zoneScorePct(zone.areaState)}
                    color={zoneColor(zone.areaState)}
                  />
                ))}
              </div>
            )}

            <div className="border-t border-[#EAEBE6] pt-3">
              <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Calendar className="h-3 w-3" /> {t('dashboard.recentFieldWork')}
              </p>
              {farmActivities.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('dashboard.noActivitiesYet')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {farmActivities.slice(0, 2).map((act) => (
                    <li key={act.id} className="flex items-center justify-between rounded-xl bg-[#F4F5F2] px-3 py-1.5 text-xs">
                      <span className="truncate font-medium text-foreground">{act.type}</span>
                      <span className="shrink-0 text-muted-foreground tabular-nums">{act.date}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </SpotlightCard>
      </div>

      {/* ROW 4: Main Node (₹750), Sub-Main Nodes per Zone, Farmer KYC & Multi-Sensor Charts */}
      <FarmHardwareNodesPanel
        farm={farm}
        weather={weather}
        tempUnit={tempUnit}
      />

      {/* ROW 5: Live Sensor & Weather Telemetry Charts */}
      <SensorTelemetryCharts
        zoneName={farm.sections[0]?.name ?? farm.name}
        cropName={farm.sections[0]?.cropName ?? 'Mixed crop'}
        hasZoneSensor={sensorMode === 'B_CONNECTED' && farm.sections.length > 0}
        sensorsConnectedOnFarm={sensorMode === 'B_CONNECTED'}
        weather={weather}
        tempUnit={tempUnit}
        compact
      />
    </PageReveal>
  );
}
