import { useMemo } from 'react';
import { BarChart3, Download, Droplets, PieChart as PieIcon, TrendingUp } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { OtherCurrencyNote } from '@/components/common/OtherCurrencyNote';
import { useFarmContext } from '@/context/FarmContext';
import { exportRowsToCsv, useOperations } from '@/context/OperationsContext';
import { BotanicalDonutChart, DualWaveAreaChart, PeakSplineAreaChart } from '@/components/charts/FarmCharts';
import { BOTANICAL_PALETTE, SliderProgressBar } from '@/components/charts/Gauges';
import { Button } from '@/components/ui/button';
import { inCurrency } from '@/lib/records';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AuroraBackground, CountUpNumber, GlowingMetricCard, SpotlightCard } from '@/components/ui/craft';

export function FarmAnalyticsPage() {
  const { activeFarm, currency } = useFarmContext();
  const { expenses, sales, irrigations, activities, harvests } = useOperations();

  const farmExpenses = useMemo(
    () => inCurrency(expenses.filter((e) => e.farmId === activeFarm?.id), currency),
    [expenses, activeFarm?.id, currency]
  );
  const farmSales = useMemo(
    () => inCurrency(sales.filter((s) => s.farmId === activeFarm?.id), currency),
    [sales, activeFarm?.id, currency]
  );
  const notCounted = [...expenses, ...sales].filter((r) => r.farmId === activeFarm?.id && r.currency !== currency).length;
  const farmIrrigations = useMemo(
    () => irrigations.filter((i) => i.farmId === activeFarm?.id && i.status === 'completed'),
    [irrigations, activeFarm?.id]
  );
  const farmActivities = useMemo(
    () => activities.filter((a) => a.farmId === activeFarm?.id),
    [activities, activeFarm?.id]
  );
  const farmHarvests = useMemo(
    () => harvests.filter((h) => h.farmId === activeFarm?.id),
    [harvests, activeFarm?.id]
  );

  const totalExp = useMemo(() => farmExpenses.reduce((acc, e) => acc + e.amount, 0), [farmExpenses]);
  const totalRev = useMemo(() => farmSales.reduce((acc, s) => acc + s.revenue, 0), [farmSales]);
  const totalWaterLiters = useMemo(() => farmIrrigations.reduce((acc, i) => acc + i.waterLiters, 0), [farmIrrigations]);

  const financeTimeline = useMemo(() => {
    const map: Record<string, { period: string; revenue: number; cost: number }> = {};
    farmExpenses.forEach((e) => {
      const k = e.date.slice(0, 7) || e.date;
      if (!map[k]) map[k] = { period: k, revenue: 0, cost: 0 };
      map[k].cost += e.amount;
    });
    farmSales.forEach((s) => {
      const k = s.saleDate.slice(0, 7) || s.saleDate;
      if (!map[k]) map[k] = { period: k, revenue: 0, cost: 0 };
      map[k].revenue += s.revenue;
    });
    return Object.values(map).sort((a, b) => a.period.localeCompare(b.period));
  }, [farmExpenses, farmSales]);

  const expenseByCategory = useMemo(() => {
    const map = new Map<string, number>();
    farmExpenses.forEach((e) => map.set(e.category, (map.get(e.category) ?? 0) + e.amount));
    return Array.from(map.entries()).map(([name, value], idx) => ({
      name,
      value,
      color: BOTANICAL_PALETTE[idx % BOTANICAL_PALETTE.length],
    }));
  }, [farmExpenses]);

  const irrigationByZone = useMemo(() => {
    const map = new Map<string, number>();
    farmIrrigations.forEach((i) => map.set(i.sectionName, (map.get(i.sectionName) ?? 0) + i.waterLiters));
    return Array.from(map.entries()).map(([zone, liters]) => ({ zone, liters }));
  }, [farmIrrigations]);

  const harvestSpline = useMemo(
    () =>
      farmHarvests
        .slice()
        .sort((a, b) => a.harvestDate.localeCompare(b.harvestDate))
        .map((h) => ({ date: h.harvestDate.slice(5), kg: h.quantityKg })),
    [farmHarvests]
  );

  const handleExportSummaryCsv = () => {
    exportRowsToCsv(
      `iotrex-performance-${activeFarm?.id ?? 'farm'}.csv`,
      ['Farm', 'Generated At', 'Metric', 'Value', 'Unit'],
      [
        [activeFarm?.name ?? 'Farm', new Date().toISOString(), 'Recorded Expenses', totalExp, currency],
        [activeFarm?.name ?? 'Farm', new Date().toISOString(), 'Recorded Revenue', totalRev, currency],
        [activeFarm?.name ?? 'Farm', new Date().toISOString(), 'Net Season Profit', totalRev - totalExp, currency],
        [activeFarm?.name ?? 'Farm', new Date().toISOString(), 'Water Applied', totalWaterLiters, 'L'],
        [activeFarm?.name ?? 'Farm', new Date().toISOString(), 'Field Activities', farmActivities.length, 'count'],
      ]
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Farm Performance"
        description="Visual performance trends across season finances, expense categories, harvest yields, and irrigation water use."
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: 'Reports & History' }, { label: 'Farm Performance' }]}
        actions={
          <Button size="sm" variant="outline" className="rounded-full" onClick={handleExportSummaryCsv}>
            <Download className="mr-1.5 h-3.5 w-3.5" /> Export Report CSV
          </Button>
        }
      />

      <OtherCurrencyNote count={notCounted} />

      {/* Executive Animated KPI Strip */}
      <div className="relative overflow-hidden rounded-3xl border border-emerald-900/20 bg-gradient-to-br from-[#0d351d] via-[#14532d] to-[#166534] p-5 text-white shadow-md">
        <AuroraBackground />
        <div className="relative z-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <GlowingMetricCard
            label="Recorded Revenue"
            value={<CountUpNumber value={totalRev} prefix={`${currency} `} />}
            sublabel={`${farmSales.length} harvest sale${farmSales.length === 1 ? '' : 's'}`}
          />
          <GlowingMetricCard
            label="Recorded Expenses"
            value={<CountUpNumber value={totalExp} prefix={`${currency} `} />}
            sublabel={`${farmExpenses.length} expense entr${farmExpenses.length === 1 ? 'y' : 'ies'}`}
          />
          <GlowingMetricCard
            label="Net Season Profit"
            value={<CountUpNumber value={totalRev - totalExp} prefix={`${currency} `} />}
            sublabel="Revenue minus expenses"
          />
          <GlowingMetricCard
            label="Water Applied"
            value={<CountUpNumber value={totalWaterLiters} suffix=" L" />}
            sublabel={`${farmActivities.length} field activities logged`}
          />
        </div>
      </div>

      {/* Row 1: Soilless Dual-Wave Cost & Revenue + Botanical Expense Donut */}
      <div className="grid gap-5 lg:grid-cols-12">
        <SpotlightCard className="lg:col-span-7">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <TrendingUp className="h-4 w-4 text-primary" /> Cost &amp; Revenue Wave ({currency})
            </CardTitle>
            <CardDescription className="text-xs">
              Chronological comparison of farm revenue and expenses
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DualWaveAreaChart
              data={financeTimeline}
              xKey="period"
              primaryKey="revenue"
              primaryLabel="Revenue"
              secondaryKey="cost"
              secondaryLabel="Expenses"
              valuePrefix={`${currency} `}
              height={240}
              emptyTitle="No financial timeline yet"
              emptySubtitle="Record expenses or harvest sales in Finance to plot trends."
            />
          </CardContent>
        </SpotlightCard>

        <SpotlightCard className="lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <PieIcon className="h-4 w-4 text-primary" /> Expense Breakdown
            </CardTitle>
            <CardDescription className="text-xs">Share of spending across farm categories</CardDescription>
          </CardHeader>
          <CardContent>
            <BotanicalDonutChart
              data={expenseByCategory}
              centerValue={`${currency} ${totalExp.toLocaleString()}`}
              centerLabel="Total Spend"
              valuePrefix={`${currency} `}
              height={200}
              emptyTitle="No expenses recorded yet"
              emptySubtitle="Add your first farm expense in Finance to see category shares."
            />
          </CardContent>
        </SpotlightCard>
      </div>

      {/* Row 2: FarmVista Harvest Yield Spline + Soilless Irrigation Share Sliders */}
      <div className="grid gap-5 lg:grid-cols-12">
        <SpotlightCard className="lg:col-span-7">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-4 w-4 text-primary" /> Harvest Yield Analysis (kg)
            </CardTitle>
            <CardDescription className="text-xs">
              Recorded harvest batches over time with automatic peak highlight
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PeakSplineAreaChart
              data={harvestSpline}
              xKey="date"
              yKey="kg"
              seriesLabel="Harvest Weight"
              valueSuffix=" kg"
              height={220}
              emptyTitle="No harvest batches recorded yet"
              emptySubtitle="Record harvests under Finance → Harvest & Revenue to visualize yield curves."
            />
          </CardContent>
        </SpotlightCard>

        <SpotlightCard className="lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Droplets className="h-4 w-4 text-sky-600" /> Water Applied by Zone
            </CardTitle>
            <CardDescription className="text-xs">Completed irrigation share across farm zones</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3.5">
            {irrigationByZone.length === 0 ? (
              <div className="flex min-h-[210px] flex-col items-center justify-center rounded-2xl border border-[#EAEBE6]/80 bg-[#F4F5F2]/75 px-6 py-8 text-center">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-sky-600 shadow-2xs ring-1 ring-[#EAEBE6]">
                  <Droplets className="h-4.5 w-4.5" />
                </div>
                <p className="font-display text-sm font-semibold text-foreground">No completed irrigation runs yet</p>
                <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
                  Log and complete an irrigation run under Irrigation Logs to see water distribution.
                </p>
              </div>
            ) : (
              irrigationByZone.map((row, idx) => (
                <SliderProgressBar
                  key={row.zone}
                  label={row.zone}
                  valueText={`${row.liters.toLocaleString()} L`}
                  percent={totalWaterLiters > 0 ? Math.round((row.liters / totalWaterLiters) * 100) : 0}
                  color={BOTANICAL_PALETTE[idx % BOTANICAL_PALETTE.length]}
                />
              ))
            )}
          </CardContent>
        </SpotlightCard>
      </div>
    </div>
  );
}
