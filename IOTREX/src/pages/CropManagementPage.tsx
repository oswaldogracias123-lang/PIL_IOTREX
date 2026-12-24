import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { z } from 'zod';
import {
  Calendar,
  CheckCircle2,
  ChevronRight,
  GitCompare,
  Plus,
  Sprout,
  Wheat,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { ClassificationBadge } from '@/components/common/StatusBadge';
import { DataFreshness } from '@/components/common/DataFreshness';
import { EmptyState } from '@/components/common/States';
import { indianSeason, localDatePlusDays, localDateString } from '@/lib/date';
import { loadJson, newId, saveJson } from '@/lib/storage';
import { useFarmContext } from '@/context/FarmContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageReveal } from '@/components/ui/craft';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const GROWTH_STAGES = [
  'Land preparation',
  'Sowing',
  'Germination',
  'Vegetative growth',
  'Flowering',
  'Fruiting',
  'Harvest',
  'Post-harvest',
] as const;

interface CropCycleRecord {
  id: string;
  farmId: string;
  sectionId: string;
  sectionName: string;
  areaAcres: number;
  cropName: string;
  variety: string;
  season: string;
  sowingDate: string;
  expectedHarvestDate: string;
  actualHarvestDate: string | null;
  irrigationMethod: string;
  previousCrop: string;
  growthStage: string;
  stageSource: 'farmer_confirmed' | 'date_estimated';
  status: 'active' | 'completed';
  yieldKg: number | null;
}

const CYCLES_STORAGE_KEY = 'iofarms_crop_cycles_v2';

const cycleFormSchema = z.object({
  sectionId: z.string().min(1, 'Select a virtual section'),
  cropName: z.string().min(2, 'Enter crop name'),
  variety: z.string().min(1, 'Enter crop variety'),
  season: z.string().min(2, 'Enter season'),
  sowingDate: z.string().min(8, 'Enter sowing date'),
  expectedHarvestDate: z.string().min(8, 'Enter expected harvest date'),
  irrigationMethod: z.string().min(2, 'Enter irrigation method'),
  previousCrop: z.string().optional().default('None recorded'),
});

const _SEED_CYCLES: CropCycleRecord[] = [
  {
    id: 'cyc-nashik-1',
    farmId: 'farm-demo-nashik-01',
    sectionId: 'sec-nashik-a',
    sectionName: 'Section A — North Tomato',
    areaAcres: 1.48,
    cropName: 'Tomato',
    variety: 'Arka Rakshak',
    season: 'Rabi 2026',
    sowingDate: '2026-10-12',
    expectedHarvestDate: '2027-01-18',
    actualHarvestDate: null,
    irrigationMethod: 'Drip Irrigation',
    previousCrop: 'Soybean',
    growthStage: 'Flowering',
    stageSource: 'farmer_confirmed',
    status: 'active',
    yieldKg: null,
  },
  {
    id: 'cyc-nashik-prev-1',
    farmId: 'farm-demo-nashik-01',
    sectionId: 'sec-nashik-a',
    sectionName: 'Section A — North Tomato',
    areaAcres: 1.48,
    cropName: 'Soybean',
    variety: 'JS-335',
    season: 'Kharif 2026',
    sowingDate: '2026-06-18',
    expectedHarvestDate: '2026-09-25',
    actualHarvestDate: '2026-09-28',
    irrigationMethod: 'Rainfed + Supplemental Drip',
    previousCrop: 'Onion',
    growthStage: 'Post-harvest',
    stageSource: 'farmer_confirmed',
    status: 'completed',
    yieldKg: 1320,
  },
  {
    id: 'cyc-nashik-2',
    farmId: 'farm-demo-nashik-01',
    sectionId: 'sec-nashik-b',
    sectionName: 'Section B — East Vineyard',
    areaAcres: 2.95,
    cropName: 'Grapes',
    variety: 'Thompson Seedless',
    season: 'Rabi 2026',
    sowingDate: '2026-09-20',
    expectedHarvestDate: '2027-02-20',
    actualHarvestDate: null,
    irrigationMethod: 'Inline Drip',
    previousCrop: 'Grapes (Perennial)',
    growthStage: 'Vegetative growth',
    stageSource: 'date_estimated',
    status: 'active',
    yieldKg: null,
  },
  {
    id: 'cyc-pune-1',
    farmId: 'farm-demo-pune-02',
    sectionId: 'sec-pune-a',
    sectionName: 'Block 1 — Onion',
    areaAcres: 1.85,
    cropName: 'Onion',
    variety: 'Bhima Super',
    season: 'Rabi 2026',
    sowingDate: '2026-10-25',
    expectedHarvestDate: '2027-02-10',
    actualHarvestDate: null,
    irrigationMethod: 'Sprinkler',
    previousCrop: 'Maize',
    growthStage: 'Vegetative growth',
    stageSource: 'farmer_confirmed',
    status: 'active',
    yieldKg: null,
  },
];

const loadCycles = () =>
  loadJson(CYCLES_STORAGE_KEY, (value: unknown): value is CropCycleRecord[] => Array.isArray(value), []);

export function CropManagementPage() {
  const { activeFarm, formatArea, updateSection } = useFarmContext();
  const [cycles, setCycles] = useState<CropCycleRecord[]>(loadCycles);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formState, setFormState] = useState({
    sectionId: '',
    cropName: '',
    variety: '',
    season: indianSeason(),
    sowingDate: localDateString(),
    expectedHarvestDate: localDatePlusDays(105),
    irrigationMethod: 'Drip Irrigation',
    previousCrop: '',
  });

  useEffect(() => {
    saveJson(CYCLES_STORAGE_KEY, cycles);
  }, [cycles]);

  const farmCycles = useMemo(
    () => cycles.filter((c) => c.farmId === activeFarm?.id),
    [cycles, activeFarm?.id]
  );

  const activeCycles = useMemo(() => farmCycles.filter((c) => c.status === 'active'), [farmCycles]);
  const completedCycles = useMemo(() => farmCycles.filter((c) => c.status === 'completed'), [farmCycles]);

  const handleCreateCycle = (e: FormEvent) => {
    e.preventDefault();
    if (!activeFarm) return;
    const parsed = cycleFormSchema.safeParse(formState);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Invalid crop cycle details');
      return;
    }
    if (parsed.data.expectedHarvestDate <= parsed.data.sowingDate) {
      setFormError('Expected harvest date must be after the sowing date');
      return;
    }
    const sec = activeFarm.sections.find((s) => s.id === parsed.data.sectionId);
    const newRecord: CropCycleRecord = {
      id: newId('cyc'),
      farmId: activeFarm.id,
      sectionId: parsed.data.sectionId,
      sectionName: sec?.name ?? 'Farm Section',
      areaAcres: sec?.areaAcres ?? activeFarm.areaAcres,
      cropName: parsed.data.cropName,
      variety: parsed.data.variety,
      season: parsed.data.season,
      sowingDate: parsed.data.sowingDate,
      expectedHarvestDate: parsed.data.expectedHarvestDate,
      actualHarvestDate: null,
      irrigationMethod: parsed.data.irrigationMethod,
      previousCrop: parsed.data.previousCrop || 'None recorded',
      growthStage: 'Sowing',
      stageSource: 'farmer_confirmed',
      status: 'active',
      yieldKg: null,
    };

    // Preserve previous cycles — never overwrite historical cycles
    setCycles((prev) => [newRecord, ...prev]);
    if (sec) {
      updateSection(activeFarm.id, sec.id, {
        cropName: parsed.data.cropName,
        variety: parsed.data.variety,
        plantingDate: parsed.data.sowingDate,
        growthStage: 'Sowing',
        stageSource: 'farmer_confirmed',
      });
    }
    setDialogOpen(false);
    setFormError(null);
  };

  const advanceStage = (cycle: CropCycleRecord) => {
    const idx = GROWTH_STAGES.indexOf(cycle.growthStage as (typeof GROWTH_STAGES)[number]);
    const nextStage = GROWTH_STAGES[Math.min(GROWTH_STAGES.length - 1, Math.max(0, idx + 1))];
    const isCompleted = nextStage === 'Post-harvest';
    setCycles((prev) =>
      prev.map((c) =>
        c.id === cycle.id
          ? {
              ...c,
              growthStage: nextStage,
              stageSource: 'farmer_confirmed',
              status: isCompleted ? 'completed' : c.status,
              actualHarvestDate: isCompleted ? localDateString() : c.actualHarvestDate,
            }
          : c
      )
    );
    // New cycles come first. An older one must not change the stage of the crop that grows there now.
    const isNewest = farmCycles.find((c) => c.sectionId === cycle.sectionId)?.id === cycle.id;
    if (activeFarm && isNewest) {
      updateSection(activeFarm.id, cycle.sectionId, {
        growthStage: nextStage,
        stageSource: 'farmer_confirmed',
      });
    }
  };

  return (
    <PageReveal className="space-y-6">
      <PageHeader
        pageNumber="04"
        title="Crop Management"
        description="Manage non-destructive crop cycles, varieties, configurable growth stages (farmer-confirmed vs estimated), and cross-cycle comparisons."
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: 'Farm Management' }, { label: 'Crop Management' }]}
        badges={
          <>
            <ClassificationBadge classification="REAL" label="CYCLE LEDGER" />
            <DataFreshness source="Crop Cycles" status="updated" detail={`${activeCycles.length} active`} />
          </>
        }
        actions={
          <Button
            size="sm"
            onClick={() => {
              setFormState((s) => ({
                ...s,
                sectionId: activeFarm?.sections[0]?.id ?? '',
              }));
              setFormError(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            New Crop Cycle
          </Button>
        }
      />

      <Tabs defaultValue="active" className="space-y-4">
        <TabsList>
          <TabsTrigger value="active" className="gap-1.5 text-xs">
            <Sprout className="h-3.5 w-3.5" /> Active Cycles ({activeCycles.length})
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-1.5 text-xs">
            <Wheat className="h-3.5 w-3.5" /> Completed Cycles ({completedCycles.length})
          </TabsTrigger>
          <TabsTrigger value="compare" className="gap-1.5 text-xs">
            <GitCompare className="h-3.5 w-3.5" /> Section &amp; Cycle Comparison
          </TabsTrigger>
        </TabsList>

        <TabsContent value="active" className="space-y-4">
          {activeCycles.length === 0 ? (
            <EmptyState
              icon={Sprout}
              title="No active crop cycles for this farm"
              description="Start a crop cycle on any virtual section. Previous cycles are always preserved in history."
              action={
                <Button size="sm" onClick={() => setDialogOpen(true)}>
                  <Plus className="mr-1.5 h-4 w-4" /> Start Crop Cycle
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {activeCycles.map((cycle) => {
                const currentStepIdx = GROWTH_STAGES.indexOf(
                  cycle.growthStage as (typeof GROWTH_STAGES)[number]
                );
                return (
                  <Card key={cycle.id} className="border-border/80">
                    <CardHeader className="pb-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <CardTitle className="font-display text-lg">
                            {cycle.cropName}{' '}
                            <span className="text-sm font-normal text-muted-foreground">
                              ({cycle.variety})
                            </span>
                          </CardTitle>
                          <CardDescription className="text-xs">
                            {cycle.sectionName} · {formatArea(cycle.areaAcres)} · {cycle.season}
                          </CardDescription>
                        </div>
                        <span
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[11px] font-medium',
                            cycle.stageSource === 'farmer_confirmed'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          )}
                        >
                          {cycle.stageSource === 'farmer_confirmed'
                            ? 'Farmer-confirmed stage'
                            : 'Date-estimated stage'}
                        </span>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {/* Growth Stage Progress Bar */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-foreground">
                            Current Stage: <strong className="text-primary">{cycle.growthStage}</strong>
                          </span>
                          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                            {currentStepIdx + 1} / {GROWTH_STAGES.length}
                          </span>
                        </div>
                        <div className="grid grid-cols-8 gap-1">
                          {GROWTH_STAGES.map((stage, i) => (
                            <div
                              key={stage}
                              title={stage}
                              className={cn(
                                'h-2 rounded-full transition-colors',
                                i <= currentStepIdx ? 'bg-primary' : 'bg-muted'
                              )}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/50 p-3 text-xs">
                        <div>
                          <span className="text-muted-foreground">Sowing Date</span>
                          <p className="font-mono font-medium tabular-nums">{cycle.sowingDate}</p>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Expected Harvest</span>
                          <p className="font-mono font-medium tabular-nums">{cycle.expectedHarvestDate}</p>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Irrigation</span>
                          <p className="font-medium">{cycle.irrigationMethod}</p>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Previous Crop</span>
                          <p className="font-medium">{cycle.previousCrop}</p>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <Button size="sm" variant="outline" onClick={() => advanceStage(cycle)}>
                          <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-primary" />
                          Confirm &amp; Advance Stage
                          <ChevronRight className="ml-1 h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="history">
          {completedCycles.length === 0 ? (
            <EmptyState
              icon={Calendar}
              title="No completed cycles archived yet"
              description="Completed harvests remain preserved here for multi-season crop rotation analysis."
            />
          ) : (
            <div className="space-y-3">
              {completedCycles.map((c) => (
                <Card key={c.id}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4 text-sm">
                    <div>
                      <p className="font-semibold">
                        {c.cropName} ({c.variety}) — <span className="text-muted-foreground">{c.sectionName}</span>
                      </p>
                      <p className="text-xs text-muted-foreground font-mono tabular-nums">
                        {c.season} · Sown {c.sowingDate} · Harvested {c.actualHarvestDate ?? c.expectedHarvestDate}
                      </p>
                    </div>
                    <div className="text-right font-mono text-xs tabular-nums">
                      <p className="font-semibold text-foreground">
                        {c.yieldKg ? `${c.yieldKg.toLocaleString()} kg` : 'Yield not recorded'}
                      </p>
                      <p className="text-muted-foreground">{formatArea(c.areaAcres)}</p>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="compare">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Cross-Section &amp; Multi-Cycle Comparison</CardTitle>
              <CardDescription>
                Normalised to your configured area unit ({formatArea(1).split(' ')[1]}) so crops are never compared with incompatible units.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="pb-2 font-medium">Section</th>
                    <th className="pb-2 font-medium">Crop &amp; Variety</th>
                    <th className="pb-2 font-medium">Season</th>
                    <th className="pb-2 font-medium">Area</th>
                    <th className="pb-2 font-medium">Stage</th>
                    <th className="pb-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {farmCycles.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 font-medium">{c.sectionName}</td>
                      <td className="py-2.5">
                        {c.cropName} <span className="text-muted-foreground">({c.variety})</span>
                      </td>
                      <td className="py-2.5 font-mono tabular-nums">{c.season}</td>
                      <td className="py-2.5 font-mono tabular-nums">{formatArea(c.areaAcres)}</td>
                      <td className="py-2.5">{c.growthStage}</td>
                      <td className="py-2.5">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[11px] font-medium',
                            c.status === 'active'
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-zinc-100 text-zinc-700'
                          )}
                        >
                          {c.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Start New Crop Cycle Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Start New Crop Cycle</DialogTitle>
            <DialogDescription>
              Creates a new cycle on the selected section without overwriting previous crop history.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateCycle} className="space-y-3 text-xs">
            <div className="space-y-1">
              <label className="font-medium">Virtual Section *</label>
              <Select
                value={formState.sectionId}
                onValueChange={(v) => setFormState((s) => ({ ...s, sectionId: v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choose a section" />
                </SelectTrigger>
                <SelectContent>
                  {(activeFarm?.sections ?? []).map((sec) => (
                    <SelectItem key={sec.id} value={sec.id}>
                      {sec.name} ({formatArea(sec.areaAcres)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Crop *</label>
                <Input
                  value={formState.cropName}
                  onChange={(e) => setFormState((s) => ({ ...s, cropName: e.target.value }))}
                  placeholder="e.g. Tomato"
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Variety *</label>
                <Input
                  value={formState.variety}
                  onChange={(e) => setFormState((s) => ({ ...s, variety: e.target.value }))}
                  placeholder="e.g. Arka Rakshak"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Sowing Date *</label>
                <Input
                  type="date"
                  value={formState.sowingDate}
                  onChange={(e) => setFormState((s) => ({ ...s, sowingDate: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Expected Harvest *</label>
                <Input
                  type="date"
                  value={formState.expectedHarvestDate}
                  onChange={(e) => setFormState((s) => ({ ...s, expectedHarvestDate: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Season *</label>
                <Input
                  value={formState.season}
                  onChange={(e) => setFormState((s) => ({ ...s, season: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Irrigation Method *</label>
                <Input
                  value={formState.irrigationMethod}
                  onChange={(e) => setFormState((s) => ({ ...s, irrigationMethod: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="font-medium">Previous Crop</label>
              <Input
                value={formState.previousCrop}
                onChange={(e) => setFormState((s) => ({ ...s, previousCrop: e.target.value }))}
                placeholder="Optional crop rotation note"
              />
            </div>
            {formError ? <p className="font-medium text-destructive">{formError}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Crop Cycle</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageReveal>
  );
}
