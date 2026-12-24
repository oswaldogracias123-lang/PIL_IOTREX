import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CheckCircle2, Clock, Droplets, Plus, Trash2, XCircle } from 'lucide-react';
import { fetchFarmWeather, type FarmWeatherBundle } from '@/services/weatherService';
import { SensorTelemetryCharts } from '@/components/charts/SensorTelemetryCharts';
import { PageHeader } from '@/components/layout/PageHeader';
import { MetricCard } from '@/components/common/MetricCard';
import { ClassificationBadge } from '@/components/common/StatusBadge';
import { DataFreshness } from '@/components/common/DataFreshness';
import { EmptyState } from '@/components/common/States';
import { localDateString } from '@/lib/date';
import { useFarmContext } from '@/context/FarmContext';
import { useOperations } from '@/context/OperationsContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

export function IrrigationManagementPage() {
  const { activeFarm, sensorMode, tempUnit } = useFarmContext();
  const { irrigations, addIrrigation, updateIrrigationStatus, deleteIrrigation } = useOperations();
  const [weather, setWeather] = useState<FarmWeatherBundle | null>(null);

  useEffect(() => {
    if (!activeFarm) return;
    let cancelled = false;
    // The weather of the farm that was open before must not be shown for this one.
    setWeather((shown) => (shown?.farmId === activeFarm.id ? shown : null));
    fetchFarmWeather(activeFarm.id, activeFarm.centroid[1], activeFarm.centroid[0])
      .then((res) => {
        if (!cancelled) setWeather(res);
      })
      .catch(() => {
        if (!cancelled) setWeather(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeFarm]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [formState, setFormState] = useState({
    sectionId: '',
    date: localDateString(),
    startTime: '06:30',
    durationMinutes: '45',
    method: 'Drip Irrigation',
    waterLiters: '1500',
    status: 'completed' as 'scheduled' | 'completed' | 'missed',
    notes: '',
  });

  const farmIrrigations = useMemo(
    () => irrigations.filter((i) => i.farmId === activeFarm?.id),
    [irrigations, activeFarm?.id]
  );

  const completedLiters = farmIrrigations
    .filter((i) => i.status === 'completed')
    .reduce((acc, i) => acc + i.waterLiters, 0);
  const scheduledCount = farmIrrigations.filter((i) => i.status === 'scheduled').length;
  const missedCount = farmIrrigations.filter((i) => i.status === 'missed').length;

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (!activeFarm) return;
    const sec = activeFarm.sections.find((s) => s.id === formState.sectionId);
    addIrrigation({
      farmId: activeFarm.id,
      sectionId: sec?.id ?? 'whole-farm',
      sectionName: sec?.name ?? 'Whole Farm',
      cropName: sec?.cropName ?? 'Mixed',
      date: formState.date,
      startTime: formState.startTime,
      durationMinutes: Number(formState.durationMinutes) || 30,
      method: formState.method,
      waterLiters: Number(formState.waterLiters) || 0,
      status: formState.status,
      cost: 0,
      notes: formState.notes,
    });
    setDialogOpen(false);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        pageNumber="10"
        title="Irrigation Management"
        description="Track irrigation schedules, completed volumes, missed runs, and optional read-only field sensor context."
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: 'Farm Operations' }, { label: 'Irrigation Management' }]}
        badges={
          <>
            <ClassificationBadge classification="REAL" label="IRRIGATION LEDGER" />
            <DataFreshness
              source="Field sensors"
              status={sensorMode === 'B_CONNECTED' ? 'delayed' : 'not_connected'}
              detail={sensorMode === 'B_CONNECTED' ? 'Connected (read-only)' : 'Optional'}
            />
          </>
        }
        actions={
          <Button
            size="sm"
            onClick={() => {
              setFormState((s) => ({ ...s, sectionId: activeFarm?.sections[0]?.id ?? '' }));
              setDialogOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" /> Log / Schedule Irrigation
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <MetricCard
          title="Completed Water Volume"
          value={`${completedLiters.toLocaleString()} L`}
          subtitle="Measured from completed irrigation records"
          icon={Droplets}
        />
        <MetricCard
          title="Upcoming Schedules"
          value={scheduledCount}
          subtitle="Planned runs across virtual sections"
          icon={Clock}
        />
        <MetricCard
          title="Missed Runs"
          value={missedCount}
          subtitle="Helps track watering gaps across zones"
          icon={XCircle}
        />
      </div>

      {/* Zone Soil Moisture & Climate Charts */}
      <SensorTelemetryCharts
        zoneName={activeFarm?.sections[0]?.name ?? activeFarm?.name ?? 'Your Farm'}
        cropName={activeFarm?.sections[0]?.cropName ?? 'Mixed crop'}
        hasZoneSensor={sensorMode === 'B_CONNECTED' && (activeFarm?.sections.length ?? 0) > 0}
        sensorsConnectedOnFarm={sensorMode === 'B_CONNECTED'}
        weather={weather}
        tempUnit={tempUnit}
        compact
      />

      {/* Logged Irrigation Volume Chart */}
      {farmIrrigations.length > 0 ? (
        <Card className="rounded-2xl border-border/80 shadow-2xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Water Applied by Run (Liters)</CardTitle>
            <CardDescription className="text-xs">
              Visual breakdown of logged irrigation volumes across your farm zones
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[200px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={farmIrrigations.slice(0, 10).reverse().map((r) => ({
                    label: `${r.date.slice(5)} (${r.sectionName.split(' ')[0]})`,
                    liters: r.waterLiters,
                  }))}
                  margin={{ top: 8, right: 12, left: -10, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val) => [`${Number(val ?? 0).toLocaleString()} L`, 'Water Applied']}
                    contentStyle={{ borderRadius: '10px', border: '1px solid #e5e7eb', fontSize: '12px' }}
                  />
                  <Bar dataKey="liters" fill="#0284c7" radius={[6, 6, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {farmIrrigations.length === 0 ? (
        <EmptyState
          icon={Droplets}
          title="No irrigation records yet"
          description="Schedule or log a drip, sprinkler, or flood irrigation cycle for this farm."
          action={
            <Button size="sm" onClick={() => setDialogOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Log Irrigation
            </Button>
          }
        />
      ) : (
        <Card className="border-border/80">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Section-Wise Irrigation History</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th className="pb-2 font-medium">Date &amp; Time</th>
                  <th className="pb-2 font-medium">Section &amp; Crop</th>
                  <th className="pb-2 font-medium">Method</th>
                  <th className="pb-2 font-medium">Duration</th>
                  <th className="pb-2 font-medium">Water</th>
                  <th className="pb-2 font-medium">Status</th>
                  <th className="pb-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {farmIrrigations.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 font-mono tabular-nums">
                      {item.date} {item.startTime}
                    </td>
                    <td className="py-2.5">
                      <span className="font-medium">{item.sectionName}</span>
                      <span className="ml-1.5 text-muted-foreground">({item.cropName})</span>
                    </td>
                    <td className="py-2.5">{item.method}</td>
                    <td className="py-2.5 font-mono tabular-nums">{item.durationMinutes} min</td>
                    <td className="py-2.5 font-mono tabular-nums">{item.waterLiters.toLocaleString()} L</td>
                    <td className="py-2.5">
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[11px] font-medium capitalize',
                          item.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-800'
                            : item.status === 'scheduled'
                              ? 'bg-blue-50 text-blue-800'
                              : 'bg-red-50 text-red-800'
                        )}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {item.status !== 'completed' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            onClick={() => updateIrrigationStatus(item.id, 'completed')}
                          >
                            <CheckCircle2 className="mr-1 h-3 w-3 text-emerald-600" /> Complete
                          </Button>
                        ) : null}
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-destructive"
                          aria-label="Delete irrigation"
                          onClick={() => deleteIrrigation(item.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Log or Schedule Irrigation</DialogTitle>
            <DialogDescription>Record water quantity, duration, and irrigation method.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-3 text-xs">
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
                  {(activeFarm?.sections ?? []).map((sec) => (
                    <SelectItem key={sec.id} value={sec.id}>
                      {sec.name} ({sec.cropName})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Date</label>
                <Input
                  type="date"
                  required
                  value={formState.date}
                  onChange={(e) => setFormState((s) => ({ ...s, date: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Start Time</label>
                <Input
                  type="time"
                  value={formState.startTime}
                  onChange={(e) => setFormState((s) => ({ ...s, startTime: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Duration (min)</label>
                <Input
                  type="number"
                  min={1}
                  value={formState.durationMinutes}
                  onChange={(e) => setFormState((s) => ({ ...s, durationMinutes: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Water Quantity (L)</label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={formState.waterLiters}
                  onChange={(e) => setFormState((s) => ({ ...s, waterLiters: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-medium">Method</label>
                <Input
                  value={formState.method}
                  onChange={(e) => setFormState((s) => ({ ...s, method: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium">Status</label>
                <Select
                  value={formState.status}
                  onValueChange={(v) =>
                    setFormState((s) => ({ ...s, status: v as typeof formState.status }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="scheduled">Scheduled</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                    <SelectItem value="missed">Missed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save Irrigation</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
