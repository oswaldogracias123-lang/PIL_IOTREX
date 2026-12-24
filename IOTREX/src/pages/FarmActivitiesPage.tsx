import { useMemo, useState, type FormEvent } from 'react';
import { Activity, Plus, Search, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ClassificationBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/States';
import { ConfirmationDialog } from '@/components/common/ConfirmationDialog';
import { localDateString } from '@/lib/date';
import { useAuth } from '@/context/AuthContext';
import { useFarmContext } from '@/context/FarmContext';
import { ACTIVITY_TYPES, useOperations, type FarmActivityRecord } from '@/context/OperationsContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function FarmActivitiesPage() {
  const { activeFarm, currency } = useFarmContext();
  const { user } = useAuth();
  const { activities, addActivity, deleteActivity } = useOperations();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FarmActivityRecord | null>(null);
  const [linkExpense, setLinkExpense] = useState(true);
  const [formState, setFormState] = useState({
    sectionId: '',
    type: ACTIVITY_TYPES[0] as (typeof ACTIVITY_TYPES)[number],
    date: localDateString(),
    quantity: '',
    unit: 'kg',
    cost: '0',
    notes: '',
  });

  const farmActivities = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activities
      .filter((a) => a.farmId === activeFarm?.id)
      .filter((a) => (typeFilter === 'all' ? true : a.type === typeFilter))
      .filter((a) => {
        if (!q) return true;
        return (
          a.type.toLowerCase().includes(q) ||
          a.sectionName.toLowerCase().includes(q) ||
          a.notes.toLowerCase().includes(q)
        );
      });
  }, [activities, activeFarm?.id, search, typeFilter]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!activeFarm) return;
    const sec = activeFarm.sections.find((s) => s.id === formState.sectionId);
    addActivity(
      {
        farmId: activeFarm.id,
        sectionId: sec?.id ?? 'whole-farm',
        sectionName: sec?.name ?? 'Whole Farm',
        type: formState.type,
        date: formState.date,
        quantity: formState.quantity || '1',
        unit: formState.unit || 'unit',
        cost: Math.max(0, Number(formState.cost) || 0),
        notes: formState.notes,
        recordedBy: (user?.user_metadata?.full_name as string | undefined) || user?.email || 'Farm owner',
      },
      currency,
      linkExpense
    );
    setDialogOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        pageNumber="09"
        title="Farm Activities"
        description="Complete ledger of field operations with automatic non-double-counted expense linking."
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: 'Farm Operations' }, { label: 'Farm Activities' }]}
        badges={<ClassificationBadge classification="REAL" label="ACTIVITY LEDGER" />}
        actions={
          <Button
            size="sm"
            onClick={() => {
              setFormState((s) => ({ ...s, sectionId: activeFarm?.sections[0]?.id ?? '' }));
              setDialogOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" /> Record Activity
          </Button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by type, section, or notes..."
            className="pl-9 bg-card"
          />
        </div>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-52 bg-card text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All 12 Activity Types</SelectItem>
            {ACTIVITY_TYPES.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {farmActivities.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No farm activities logged yet"
          description="Record sowing, fertiliser, spraying, pruning, or harvest operations for this farm."
          action={
            <Button size="sm" onClick={() => setDialogOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Record Activity
            </Button>
          }
        />
      ) : (
        <Card className="border-border/80">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Chronological Activity Ledger ({farmActivities.length})</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="pb-2 font-medium">Date</th>
                  <th className="pb-2 font-medium">Activity</th>
                  <th className="pb-2 font-medium">Section</th>
                  <th className="pb-2 font-medium">Quantity</th>
                  <th className="pb-2 font-medium">Cost</th>
                  <th className="pb-2 font-medium">Notes</th>
                  <th className="pb-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {farmActivities.map((act) => (
                  <tr key={act.id}>
                    <td className="py-2.5 font-mono tabular-nums">{act.date}</td>
                    <td className="py-2.5 font-semibold text-foreground">{act.type}</td>
                    <td className="py-2.5">{act.sectionName}</td>
                    <td className="py-2.5 font-mono tabular-nums">
                      {act.quantity} {act.unit}
                    </td>
                    <td className="py-2.5 font-mono tabular-nums">
                      {act.cost > 0 ? `${act.currency ?? currency} ${act.cost.toLocaleString()}` : '—'}
                      {act.linkedExpenseId ? (
                        <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-emerald-800">
                          Linked
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2.5 max-w-xs truncate text-muted-foreground">{act.notes || '—'}</td>
                    <td className="py-2.5 text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive"
                        aria-label="Delete activity"
                        onClick={() => setDeleteTarget(act)}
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
            <DialogTitle>Record Farm Activity</DialogTitle>
            <DialogDescription>
              Log field work scoped to {activeFarm?.name ?? 'the active farm'}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Activity Type *</label>
                <Select
                  value={formState.type}
                  onValueChange={(v) =>
                    setFormState((s) => ({ ...s, type: v as (typeof ACTIVITY_TYPES)[number] }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACTIVITY_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="font-medium">Section</label>
                <Select
                  value={formState.sectionId}
                  onValueChange={(v) => setFormState((s) => ({ ...s, sectionId: v }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Whole Farm" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="whole-farm">Whole Farm</SelectItem>
                    {(activeFarm?.sections ?? []).map((sec) => (
                      <SelectItem key={sec.id} value={sec.id}>
                        {sec.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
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
                <label className="font-medium">Quantity</label>
                <Input
                  value={formState.quantity}
                  onChange={(e) => setFormState((s) => ({ ...s, quantity: e.target.value }))}
                  placeholder="25"
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Unit</label>
                <Input
                  value={formState.unit}
                  onChange={(e) => setFormState((s) => ({ ...s, unit: e.target.value }))}
                  placeholder="kg / L / hrs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Cost ({currency})</label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={formState.cost}
                  onChange={(e) => setFormState((s) => ({ ...s, cost: e.target.value }))}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border px-3 pt-1">
                <span className="text-[11px] font-medium">Auto-link to Expenses</span>
                <Switch checked={linkExpense} onCheckedChange={setLinkExpense} />
              </div>
            </div>
            <div className="space-y-1">
              <label className="font-medium">Notes</label>
              <Input
                value={formState.notes}
                onChange={(e) => setFormState((s) => ({ ...s, notes: e.target.value }))}
                placeholder="Application dosage, weather notes, etc."
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Activity</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete activity record?"
        description="Removes this activity from the local farm ledger."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteActivity(deleteTarget.id);
        }}
      />
    </div>
  );
}
