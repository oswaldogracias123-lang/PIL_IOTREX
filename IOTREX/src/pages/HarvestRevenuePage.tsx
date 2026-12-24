import { useMemo, useState, type FormEvent } from 'react';
import { IndianRupee, Plus, Trash2, TrendingUp, Wheat } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { MandiPricesCard } from '@/components/common/MandiPricesCard';
import { MetricCard } from '@/components/common/MetricCard';
import { ClassificationBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/States';
import { OtherCurrencyNote } from '@/components/common/OtherCurrencyNote';
import { localDateString } from '@/lib/date';
import { inCurrency, zoneOfCrop } from '@/lib/records';
import { useFarmContext } from '@/context/FarmContext';
import { useOperations, type HarvestRecord, type SaleRecord } from '@/context/OperationsContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BotanicalDonutChart, PeakSplineAreaChart } from '@/components/charts/FarmCharts';
import { SpotlightCard } from '@/components/ui/craft';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function HarvestRevenuePage() {
  const { activeFarm, currency, formatArea } = useFarmContext();
  const {
    harvests,
    sales,
    expenses,
    addHarvest,
    deleteHarvest,
    addSale,
    deleteSale,
    getRemainingHarvestKg,
  } = useOperations();

  const [harvestDialogOpen, setHarvestDialogOpen] = useState(false);
  const [saleDialogOpen, setSaleDialogOpen] = useState(false);
  const [harvestError, setHarvestError] = useState<string | null>(null);
  const [saleError, setSaleError] = useState<string | null>(null);

  const [harvestForm, setHarvestForm] = useState({
    cropName: 'Tomato',
    harvestDate: localDateString(),
    quantityKg: '500',
    areaAcres: '1.5',
    grade: 'Grade A' as HarvestRecord['grade'],
    notes: '',
  });

  const [saleForm, setSaleForm] = useState({
    harvestId: '',
    buyer: '',
    market: 'Nashik APMC',
    quantitySoldKg: '',
    pricePerKg: '',
    saleDate: localDateString(),
    paymentStatus: 'Paid' as SaleRecord['paymentStatus'],
    notes: '',
  });

  const farmHarvests = useMemo(
    () => harvests.filter((h) => h.farmId === activeFarm?.id),
    [harvests, activeFarm?.id]
  );
  const farmSales = useMemo(
    () => sales.filter((s) => s.farmId === activeFarm?.id),
    [sales, activeFarm?.id]
  );
  const farmExpenses = expenses.filter((e) => e.farmId === activeFarm?.id);
  const countedExpenses = inCurrency(farmExpenses, currency);
  const countedSales = inCurrency(farmSales, currency);
  const totalRecordedExpenses = countedExpenses.reduce((acc, e) => acc + e.amount, 0);
  const notCounted = farmExpenses.length - countedExpenses.length + farmSales.length - countedSales.length;

  // Unsold harvest first, then what is growing now.
  const mandiCrops = Array.from(
    new Set(
      [
        ...farmHarvests.filter((h) => getRemainingHarvestKg(h.id) > 0).map((h) => h.cropName),
        ...(activeFarm?.sections ?? []).map((s) => s.cropName),
      ]
        .map((name) => name.trim())
        .filter((name) => name && name !== 'Unassigned')
    )
  );

  const totalHarvestedKg = farmHarvests.reduce((acc, h) => acc + h.quantityKg, 0);
  const totalSoldKg = farmSales.reduce((acc, s) => acc + s.quantitySoldKg, 0);
  const totalRemainingKg = Math.max(0, totalHarvestedKg - totalSoldKg);
  const totalRevenue = countedSales.reduce((acc, s) => acc + s.revenue, 0);
  const recordedProfit = totalRevenue - totalRecordedExpenses;
  const totalHarvestAreaAcres = farmHarvests.reduce((acc, h) => acc + h.areaAcres, 0);
  const yieldPerAcre = totalHarvestAreaAcres > 0 ? totalHarvestedKg / totalHarvestAreaAcres : 0;

  const handleCreateHarvest = (e: FormEvent) => {
    e.preventDefault();
    if (!activeFarm) return;
    const quantityKg = Number(harvestForm.quantityKg);
    const areaAcres = Number(harvestForm.areaAcres);
    if (!(quantityKg > 0) || !(areaAcres > 0)) {
      setHarvestError('Enter a harvested quantity and an area greater than zero.');
      return;
    }
    setHarvestError(null);
    addHarvest({
      farmId: activeFarm.id,
      sectionName: zoneOfCrop(activeFarm.sections, harvestForm.cropName),
      cropName: harvestForm.cropName,
      harvestDate: harvestForm.harvestDate,
      quantityKg,
      areaAcres,
      grade: harvestForm.grade,
      notes: harvestForm.notes,
    });
    setHarvestDialogOpen(false);
  };

  const handleCreateSale = (e: FormEvent) => {
    e.preventDefault();
    if (!activeFarm) return;
    const targetHarvest = farmHarvests.find((h) => h.id === saleForm.harvestId);
    if (!targetHarvest) {
      setSaleError('Select a harvest batch to sell from.');
      return;
    }
    const res = addSale({
      farmId: activeFarm.id,
      harvestId: targetHarvest.id,
      cropName: targetHarvest.cropName,
      buyer: saleForm.buyer || 'APMC Buyer',
      market: saleForm.market,
      quantitySoldKg: Number(saleForm.quantitySoldKg) || 0,
      pricePerKg: Number(saleForm.pricePerKg) || 0,
      currency,
      saleDate: saleForm.saleDate,
      paymentStatus: saleForm.paymentStatus,
      notes: saleForm.notes,
    });
    if (!res.ok) {
      setSaleError(res.error ?? 'Invalid sale quantity');
      return;
    }
    setSaleError(null);
    setSaleDialogOpen(false);
  };

  const harvestSplineData = useMemo(
    () =>
      farmHarvests
        .slice()
        .sort((a, b) => a.harvestDate.localeCompare(b.harvestDate))
        .map((h) => ({ date: h.harvestDate.slice(5), kg: h.quantityKg })),
    [farmHarvests]
  );

  const inventoryDonutData = useMemo(
    () => [
      { name: 'Sold', value: totalSoldKg, color: '#14532D' },
      { name: 'In Stock', value: totalRemainingKg, color: '#84CC16' },
    ],
    [totalSoldKg, totalRemainingKg]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Harvest & Revenue"
        description="Track harvested inventory, crop sales, yield per acre, and season profit."
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: 'Finance' }, { label: 'Harvest & Revenue' }]}
        badges={<ClassificationBadge classification="REAL" label="MULTI-SALE INVENTORY" />}
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              disabled={farmHarvests.length === 0}
              onClick={() => {
                setSaleForm((s) => ({ ...s, harvestId: farmHarvests[0]?.id ?? '' }));
                setSaleError(null);
                setSaleDialogOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Record Sale
            </Button>
            <Button size="sm" className="rounded-full bg-[#16A34A] text-white hover:bg-[#14532D]" onClick={() => setHarvestDialogOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Record Harvest
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Harvested vs Remaining"
          value={`${totalHarvestedKg.toLocaleString()} kg`}
          subtitle={`Sold: ${totalSoldKg.toLocaleString()} kg · Remaining: ${totalRemainingKg.toLocaleString()} kg`}
          icon={Wheat}
        />
        <MetricCard
          title="Recorded Revenue"
          value={`${currency} ${totalRevenue.toLocaleString()}`}
          subtitle={`${farmSales.length} sale transactions`}
          icon={IndianRupee}
        />
        <MetricCard
          title="Recorded Profit"
          value={`${currency} ${recordedProfit.toLocaleString()}`}
          subtitle={`Revenue − Recorded Expenses (${currency} ${totalRecordedExpenses.toLocaleString()})`}
          icon={TrendingUp}
        />
        <MetricCard
          title="Yield per Acre"
          value={yieldPerAcre > 0 ? `${yieldPerAcre.toFixed(0)} kg/ac` : '—'}
          subtitle={totalHarvestAreaAcres > 0 ? `Across ${formatArea(totalHarvestAreaAcres)}` : 'No harvest area'}
          icon={Wheat}
        />
      </div>

      <OtherCurrencyNote count={notCounted} />

      {activeFarm ? <MandiPricesCard farm={activeFarm} crops={mandiCrops} /> : null}

      {/* Live Harvest & Stock Charts Row */}
      <div className="grid gap-5 lg:grid-cols-12">
        <SpotlightCard className="lg:col-span-7">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Harvest Yield Trend (kg)</CardTitle>
            <CardDescription className="text-xs">Recorded harvest quantities across dates</CardDescription>
          </CardHeader>
          <CardContent>
            <PeakSplineAreaChart
              data={harvestSplineData}
              xKey="date"
              yKey="kg"
              seriesLabel="Harvest"
              valueSuffix=" kg"
              height={200}
              emptyTitle="No harvests recorded yet"
              emptySubtitle="Click Record Harvest to plot your seasonal yield curve."
            />
          </CardContent>
        </SpotlightCard>

        <SpotlightCard className="lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Inventory Status (kg)</CardTitle>
            <CardDescription className="text-xs">Sold harvest vs remaining stock on hand</CardDescription>
          </CardHeader>
          <CardContent>
            <BotanicalDonutChart
              data={inventoryDonutData}
              centerValue={`${totalHarvestedKg.toLocaleString()} kg`}
              centerLabel="Total Harvest"
              valueSuffix=" kg"
              height={190}
              emptyTitle="No harvest stock yet"
              emptySubtitle="Record a harvest batch to track sold vs remaining weight."
            />
          </CardContent>
        </SpotlightCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="border-border/80">
          <CardHeader>
            <CardTitle className="text-base">Harvest Batches ({farmHarvests.length})</CardTitle>
            <CardDescription>Record multiple sales per harvest batch while tracking remaining stock.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {farmHarvests.length === 0 ? (
              <EmptyState
                icon={Wheat}
                title="No harvest records yet"
                description="Log actual harvested produce by section and grade."
              />
            ) : (
              farmHarvests.map((h) => {
                const remaining = getRemainingHarvestKg(h.id);
                return (
                  <div
                    key={h.id}
                    className="flex items-center justify-between rounded-lg border border-border p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-foreground">
                        {h.cropName} · {h.grade} ({h.sectionName})
                      </p>
                      <p className="font-mono text-muted-foreground tabular-nums">
                        {h.harvestDate} · Harvested {h.quantityKg} kg · Remaining{' '}
                        <strong className="text-primary">{remaining} kg</strong>
                      </p>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive"
                      aria-label="Delete harvest"
                      onClick={() => deleteHarvest(h.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card className="border-border/80">
          <CardHeader>
            <CardTitle className="text-base">Sales Transactions ({farmSales.length})</CardTitle>
            <CardDescription>Revenue = Quantity Sold × Selling Price.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {farmSales.length === 0 ? (
              <EmptyState
                icon={IndianRupee}
                title="No sales recorded yet"
                description="Record a sale against any harvest batch with available remaining inventory."
              />
            ) : (
              farmSales.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-lg border border-border p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-foreground">
                      {s.cropName} → {s.buyer} ({s.market})
                    </p>
                    <p className="font-mono text-muted-foreground tabular-nums">
                      {s.saleDate} · {s.quantitySoldKg} kg × {s.currency} {s.pricePerKg}/kg · {s.paymentStatus}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      {s.currency} {s.revenue.toLocaleString()}
                    </span>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive"
                      aria-label="Delete sale"
                      onClick={() => deleteSale(s.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Record Harvest Dialog */}
      <Dialog open={harvestDialogOpen} onOpenChange={setHarvestDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record Harvest Batch</DialogTitle>
            <DialogDescription>Capture actual harvested quantity and grade.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateHarvest} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Crop *</label>
                <Input
                  required
                  value={harvestForm.cropName}
                  onChange={(e) => setHarvestForm((s) => ({ ...s, cropName: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Harvest Date *</label>
                <Input
                  type="date"
                  required
                  value={harvestForm.harvestDate}
                  onChange={(e) => setHarvestForm((s) => ({ ...s, harvestDate: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Quantity (kg) *</label>
                <Input
                  type="number"
                  min={0.01}
                  step="any"
                  required
                  value={harvestForm.quantityKg}
                  onChange={(e) => setHarvestForm((s) => ({ ...s, quantityKg: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Harvested Area (acres)</label>
                <Input
                  type="number"
                  step="any"
                  min={0.01}
                  required
                  value={harvestForm.areaAcres}
                  onChange={(e) => setHarvestForm((s) => ({ ...s, areaAcres: e.target.value }))}
                />
              </div>
            </div>
            {harvestError ? <p className="text-xs font-medium text-destructive">{harvestError}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setHarvestDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Harvest</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Sale Dialog */}
      <Dialog open={saleDialogOpen} onOpenChange={setSaleDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Record Produce Sale</DialogTitle>
            <DialogDescription>Validates against remaining harvest stock to prevent double-counting.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateSale} className="space-y-3 text-xs">
            <div className="space-y-1">
              <label className="font-medium">Harvest Batch *</label>
              <Select
                value={saleForm.harvestId}
                onValueChange={(v) => setSaleForm((s) => ({ ...s, harvestId: v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choose harvest batch" />
                </SelectTrigger>
                <SelectContent>
                  {farmHarvests.map((h) => (
                    <SelectItem key={h.id} value={h.id}>
                      {h.cropName} ({h.harvestDate}) — {getRemainingHarvestKg(h.id)} kg left
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Quantity Sold (kg) *</label>
                <Input
                  type="number"
                  min={0.01}
                  step="any"
                  required
                  value={saleForm.quantitySoldKg}
                  onChange={(e) => setSaleForm((s) => ({ ...s, quantitySoldKg: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Price / kg ({currency}) *</label>
                <Input
                  type="number"
                  min={0.01}
                  step="any"
                  required
                  value={saleForm.pricePerKg}
                  onChange={(e) => setSaleForm((s) => ({ ...s, pricePerKg: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Buyer</label>
                <Input
                  value={saleForm.buyer}
                  onChange={(e) => setSaleForm((s) => ({ ...s, buyer: e.target.value }))}
                  placeholder="Buyer / Trader"
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Market / Mandi</label>
                <Input
                  value={saleForm.market}
                  onChange={(e) => setSaleForm((s) => ({ ...s, market: e.target.value }))}
                />
              </div>
            </div>
            {saleError ? <p className="font-medium text-destructive">{saleError}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSaleDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Sale</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
