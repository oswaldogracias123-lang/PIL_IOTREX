import { useMemo, useState, type FormEvent } from 'react';
import { Coins, Download, Plus, Search, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { MetricCard } from '@/components/common/MetricCard';
import { ClassificationBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/States';
import { ConfirmationDialog } from '@/components/common/ConfirmationDialog';
import { OtherCurrencyNote } from '@/components/common/OtherCurrencyNote';
import { localDateString } from '@/lib/date';
import { inCurrency } from '@/lib/records';
import { useFarmContext } from '@/context/FarmContext';
import {
  EXPENSE_CATEGORIES,
  exportRowsToCsv,
  useOperations,
  type ExpenseRecord,
} from '@/context/OperationsContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BotanicalDonutChart, PeakSplineAreaChart } from '@/components/charts/FarmCharts';
import { BOTANICAL_PALETTE } from '@/components/charts/Gauges';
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

export function ExpenseManagementPage() {
  const { activeFarm, currency } = useFarmContext();
  const { expenses, addExpense, deleteExpense } = useOperations();

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseRecord | null>(null);
  const [formState, setFormState] = useState({
    category: EXPENSE_CATEGORIES[0] as (typeof EXPENSE_CATEGORIES)[number],
    amount: '',
    date: localDateString(),
    sectionName: '',
    cropName: '',
    vendor: '',
    paymentMethod: 'UPI' as ExpenseRecord['paymentMethod'],
    notes: '',
  });

  const farmExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses
      .filter((e) => e.farmId === activeFarm?.id)
      .filter((e) => (catFilter === 'all' ? true : e.category === catFilter))
      .filter((e) => {
        if (!q) return true;
        return (
          e.category.toLowerCase().includes(q) ||
          e.vendor.toLowerCase().includes(q) ||
          e.cropName.toLowerCase().includes(q) ||
          e.notes.toLowerCase().includes(q)
        );
      });
  }, [expenses, activeFarm?.id, search, catFilter]);

  const countedExpenses = useMemo(() => inCurrency(farmExpenses, currency), [farmExpenses, currency]);
  const totalSpent = countedExpenses.reduce((acc, e) => acc + e.amount, 0);
  const topCategory = useMemo(() => {
    const map = new Map<string, number>();
    countedExpenses.forEach((e) => map.set(e.category, (map.get(e.category) ?? 0) + e.amount));
    let best = '—';
    let max = 0;
    map.forEach((val, key) => {
      if (val > max) {
        max = val;
        best = key;
      }
    });
    return best;
  }, [countedExpenses]);

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!activeFarm) return;
    const amt = Number(formState.amount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    addExpense({
      farmId: activeFarm.id,
      sectionName: formState.sectionName || 'Whole Farm',
      cropName: formState.cropName || 'General',
      date: formState.date,
      category: formState.category,
      amount: amt,
      currency,
      vendor: formState.vendor || 'Direct',
      paymentMethod: formState.paymentMethod,
      notes: formState.notes,
    });
    setDialogOpen(false);
    setFormState((s) => ({ ...s, amount: '', vendor: '', notes: '' }));
  };

  const handleExportCsv = () => {
    exportRowsToCsv(
      `iotrex-expenses-${activeFarm?.id ?? 'farm'}.csv`,
      ['Date', 'Category', 'Section', 'Crop', 'Vendor', 'Payment', 'Currency', 'Amount', 'Notes'],
      farmExpenses.map((e) => [
        e.date,
        e.category,
        e.sectionName,
        e.cropName,
        e.vendor,
        e.paymentMethod,
        e.currency,
        e.amount,
        e.notes,
      ])
    );
  };

  const categoryChartData = useMemo(() => {
    const map = new Map<string, number>();
    countedExpenses.forEach((e) => map.set(e.category, (map.get(e.category) ?? 0) + e.amount));
    return Array.from(map.entries()).map(([name, value], idx) => ({
      name,
      value,
      color: BOTANICAL_PALETTE[idx % BOTANICAL_PALETTE.length],
    }));
  }, [countedExpenses]);

  const spendTimelineData = useMemo(() => {
    const map = new Map<string, number>();
    countedExpenses.forEach((e) => map.set(e.date, (map.get(e.date) ?? 0) + e.amount));
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, amount]) => ({ date: date.slice(5), amount }));
  }, [countedExpenses]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Expense Management"
        description="Track farm input costs across categories and linked field activities."
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: 'Finance' }, { label: 'Expenses' }]}
        badges={<ClassificationBadge classification="REAL" label="EXPENSE LEDGER" />}
        actions={
          <>
            <Button size="sm" variant="outline" className="rounded-full" onClick={handleExportCsv} disabled={farmExpenses.length === 0}>
              <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
            </Button>
            <Button size="sm" className="rounded-full bg-[#16A34A] text-white hover:bg-[#14532D]" onClick={() => setDialogOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Add Expense
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard
          title="Recorded Expenses"
          value={`${currency} ${totalSpent.toLocaleString()}`}
          subtitle={`${farmExpenses.length} expense entries`}
          icon={Coins}
        />
        <MetricCard
          title="Top Cost Category"
          value={topCategory}
          subtitle="Highest expenditure share"
          icon={Coins}
        />
        <MetricCard
          title="Activity-Linked Entries"
          value={farmExpenses.filter((e) => e.linkedActivityId).length}
          subtitle="Logged directly from field work"
          icon={Coins}
        />
      </div>

      <OtherCurrencyNote count={farmExpenses.length - countedExpenses.length} />

      {/* Live Expense Charts Row (Soilless Donut + FarmVista Spline) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <SpotlightCard className="lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Spending by Category</CardTitle>
            <CardDescription className="text-xs">Share of costs across input categories</CardDescription>
          </CardHeader>
          <CardContent>
            <BotanicalDonutChart
              data={categoryChartData}
              centerValue={`${currency} ${totalSpent.toLocaleString()}`}
              centerLabel="Total Spent"
              valuePrefix={`${currency} `}
              height={190}
              emptyTitle="No expenses recorded yet"
              emptySubtitle="Click Add Expense to see category shares."
            />
          </CardContent>
        </SpotlightCard>

        <SpotlightCard className="lg:col-span-7">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Expense Timeline ({currency})</CardTitle>
            <CardDescription className="text-xs">Daily farm expenditure curve with peak highlight</CardDescription>
          </CardHeader>
          <CardContent>
            <PeakSplineAreaChart
              data={spendTimelineData}
              xKey="date"
              yKey="amount"
              seriesLabel="Spend"
              valuePrefix={`${currency} `}
              strokeColor="#ea580c"
              height={200}
              emptyTitle="No spend history yet"
              emptySubtitle="Your spending trend will chart automatically as you log expenses."
            />
          </CardContent>
        </SpotlightCard>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor, crop, category, or notes..."
            className="pl-9 bg-card"
          />
        </div>
        <Select value={catFilter} onValueChange={setCatFilter}>
          <SelectTrigger className="w-48 bg-card text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All 11 Categories</SelectItem>
            {EXPENSE_CATEGORIES.map((cat) => (
              <SelectItem key={cat} value={cat}>
                {cat}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {farmExpenses.length === 0 ? (
        <EmptyState
          icon={Coins}
          title="No expenses recorded"
          description="Add seed, fertiliser, pesticide, labour, fuel, or equipment expenses to track real farm profitability."
          action={
            <Button size="sm" onClick={() => setDialogOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Add Expense
            </Button>
          }
        />
      ) : (
        <Card className="border-border/80">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Expense Ledger</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="pb-2 font-medium">Date</th>
                  <th className="pb-2 font-medium">Category</th>
                  <th className="pb-2 font-medium">Section / Crop</th>
                  <th className="pb-2 font-medium">Vendor</th>
                  <th className="pb-2 font-medium">Payment</th>
                  <th className="pb-2 text-right font-medium">Amount</th>
                  <th className="pb-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {farmExpenses.map((exp) => (
                  <tr key={exp.id}>
                    <td className="py-2.5 font-mono tabular-nums">{exp.date}</td>
                    <td className="py-2.5 font-semibold">{exp.category}</td>
                    <td className="py-2.5">
                      {exp.sectionName} · <span className="text-muted-foreground">{exp.cropName}</span>
                    </td>
                    <td className="py-2.5">{exp.vendor}</td>
                    <td className="py-2.5">{exp.paymentMethod}</td>
                    <td className="py-2.5 text-right font-mono font-semibold tabular-nums">
                      {exp.currency} {exp.amount.toLocaleString()}
                    </td>
                    <td className="py-2.5 text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive"
                        aria-label="Delete expense"
                        onClick={() => setDeleteTarget(exp)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Farm Expense ({currency})</DialogTitle>
            <DialogDescription>Recorded directly into the farm financial ledger.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Category *</label>
                <Select
                  value={formState.category}
                  onValueChange={(v) =>
                    setFormState((s) => ({ ...s, category: v as (typeof EXPENSE_CATEGORIES)[number] }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="font-medium">Amount ({currency}) *</label>
                <Input
                  type="number"
                  min={0.01}
                  step="any"
                  required
                  value={formState.amount}
                  onChange={(e) => setFormState((s) => ({ ...s, amount: e.target.value }))}
                  placeholder="1500"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Date *</label>
                <Input
                  type="date"
                  required
                  value={formState.date}
                  onChange={(e) => setFormState((s) => ({ ...s, date: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Payment Method</label>
                <Select
                  value={formState.paymentMethod}
                  onValueChange={(v) =>
                    setFormState((s) => ({ ...s, paymentMethod: v as ExpenseRecord['paymentMethod'] }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="UPI">UPI</SelectItem>
                    <SelectItem value="Cash">Cash</SelectItem>
                    <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                    <SelectItem value="Credit / Udhar">Credit / Udhar</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Vendor</label>
                <Input
                  value={formState.vendor}
                  onChange={(e) => setFormState((s) => ({ ...s, vendor: e.target.value }))}
                  placeholder="Supplier name"
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Crop</label>
                <Input
                  value={formState.cropName}
                  onChange={(e) => setFormState((s) => ({ ...s, cropName: e.target.value }))}
                  placeholder="Tomato / Grapes"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="font-medium">Notes</label>
              <Input
                value={formState.notes}
                onChange={(e) => setFormState((s) => ({ ...s, notes: e.target.value }))}
                placeholder="Bill reference or remarks"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Expense</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete expense record?"
        description="Removes this expense from the ledger and recalculates farm profit."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteExpense(deleteTarget.id);
        }}
      />
    </div>
  );
}
