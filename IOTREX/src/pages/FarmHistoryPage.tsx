import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  Coins,
  Droplets,
  History,
  Layers,
  Map,
  Search,
  Wheat,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ClassificationBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/States';
import { useFarmContext } from '@/context/FarmContext';
import { useOperations } from '@/context/OperationsContext';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface TimelineEvent {
  id: string;
  date: string;
  category: 'spatial' | 'activity' | 'irrigation' | 'expense' | 'harvest' | 'sale';
  title: string;
  detail: string;
  targetRoute: string;
}

export function FarmHistoryPage() {
  const navigate = useNavigate();
  const { activeFarm, formatArea } = useFarmContext();
  const { activities, irrigations, expenses, harvests, sales } = useOperations();

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');

  const events = useMemo<TimelineEvent[]>(() => {
    if (!activeFarm) return [];
    const list: TimelineEvent[] = [];

    activeFarm.boundaryVersions.forEach((bv) => {
      list.push({
        id: `bv-${bv.versionId}`,
        date: bv.createdAt.slice(0, 10),
        category: 'spatial',
        title: `Farm Boundary v${bv.versionNo} saved`,
        detail: `${formatArea(bv.areaAcres)} · ${bv.reason}`,
        targetRoute: '/map',
      });
    });

    activeFarm.sections.forEach((sec) => {
      list.push({
        id: `sec-${sec.id}`,
        date: sec.updatedAt.slice(0, 10),
        category: 'spatial',
        title: `Virtual Section "${sec.name}" (v${sec.versionNo})`,
        detail: `${sec.cropName} (${sec.variety}) · ${formatArea(sec.areaAcres)} · Stage: ${sec.growthStage}`,
        targetRoute: '/map',
      });
    });

    activities
      .filter((a) => a.farmId === activeFarm.id)
      .forEach((a) => {
        list.push({
          id: a.id,
          date: a.date,
          category: 'activity',
          title: `${a.type} — ${a.sectionName}`,
          detail: `${a.quantity} ${a.unit}${a.notes ? ` · ${a.notes}` : ''}`,
          targetRoute: '/activities',
        });
      });

    irrigations
      .filter((i) => i.farmId === activeFarm.id)
      .forEach((i) => {
        list.push({
          id: i.id,
          date: i.date,
          category: 'irrigation',
          title: `Irrigation (${i.status}) — ${i.sectionName}`,
          detail: `${i.method} · ${i.durationMinutes} min · ${i.waterLiters.toLocaleString()} L`,
          targetRoute: '/irrigation',
        });
      });

    expenses
      .filter((e) => e.farmId === activeFarm.id)
      .forEach((e) => {
        list.push({
          id: e.id,
          date: e.date,
          category: 'expense',
          title: `Expense: ${e.category} (${e.currency} ${e.amount.toLocaleString()})`,
          detail: `${e.vendor} · ${e.sectionName} (${e.paymentMethod})`,
          targetRoute: '/expenses',
        });
      });

    harvests
      .filter((h) => h.farmId === activeFarm.id)
      .forEach((h) => {
        list.push({
          id: h.id,
          date: h.harvestDate,
          category: 'harvest',
          title: `Harvest: ${h.cropName} (${h.quantityKg.toLocaleString()} kg)`,
          detail: `${h.sectionName} · ${h.grade}`,
          targetRoute: '/harvest',
        });
      });

    sales
      .filter((s) => s.farmId === activeFarm.id)
      .forEach((s) => {
        list.push({
          id: s.id,
          date: s.saleDate,
          category: 'sale',
          title: `Sale: ${s.cropName} (${s.currency} ${s.revenue.toLocaleString()})`,
          detail: `${s.quantitySoldKg} kg → ${s.buyer} (${s.market})`,
          targetRoute: '/harvest',
        });
      });

    const q = search.trim().toLowerCase();
    return list
      .filter((e) => (catFilter === 'all' ? true : e.category === catFilter))
      .filter((e) =>
        !q ? true : e.title.toLowerCase().includes(q) || e.detail.toLowerCase().includes(q)
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [activeFarm, activities, irrigations, expenses, harvests, sales, search, catFilter, formatArea]);

  const iconFor = (cat: TimelineEvent['category']) => {
    switch (cat) {
      case 'spatial':
        return Map;
      case 'activity':
        return Activity;
      case 'irrigation':
        return Droplets;
      case 'expense':
        return Coins;
      case 'harvest':
      case 'sale':
        return Wheat;
      default:
        return Layers;
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        pageNumber="14"
        title="Farm History"
        description="Chronological Digital Farm Twin history aggregating boundary versions, virtual sections, activities, irrigation, expenses, harvests, and sales."
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: 'Reports & History' }, { label: 'Farm History' }]}
        badges={<ClassificationBadge classification="REAL" label="UNIFIED AUDIT TIMELINE" />}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search farm history events..."
            className="pl-9 bg-card"
          />
        </div>
        <Select value={catFilter} onValueChange={setCatFilter}>
          <SelectTrigger className="w-48 bg-card text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Event Types ({events.length})</SelectItem>
            <SelectItem value="spatial">Spatial &amp; Boundaries</SelectItem>
            <SelectItem value="activity">Farm Activities</SelectItem>
            <SelectItem value="irrigation">Irrigation</SelectItem>
            <SelectItem value="expense">Expenses</SelectItem>
            <SelectItem value="harvest">Harvests</SelectItem>
            <SelectItem value="sale">Sales</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {events.length === 0 ? (
        <EmptyState
          icon={History}
          title="No matching history records"
          description="Create boundaries, sections, activities, or harvest records to build your farm's permanent history."
        />
      ) : (
        <div className="space-y-3">
          {events.map((ev) => {
            const Icon = iconFor(ev.category);
            return (
              <div
                key={ev.id}
                className="flex flex-col gap-3 rounded-xl border border-border/80 bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 rounded-lg bg-accent p-2 text-primary">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold text-muted-foreground tabular-nums">
                        {ev.date}
                      </span>
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                        {ev.category}
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm font-semibold text-foreground">{ev.title}</p>
                    <p className="text-xs text-muted-foreground">{ev.detail}</p>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="shrink-0 text-xs"
                  onClick={() => navigate(ev.targetRoute)}
                >
                  Open Source
                  <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
