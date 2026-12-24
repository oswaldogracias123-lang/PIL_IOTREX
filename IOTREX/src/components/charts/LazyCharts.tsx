/**
 * The charts library is large. These load it after the page is on the screen, and keep the
 * space free so that nothing jumps when the chart appears.
 */
import { lazy, Suspense, type ComponentType } from 'react';
import { Skeleton } from '@/components/ui/skeleton';

function deferred<P extends object>(load: () => Promise<ComponentType<P>>, defaultHeight: number) {
  const Chart = lazy(async (): Promise<{ default: ComponentType<P> }> => {
    try {
      return { default: await load() };
    } catch {
      // Without a connection one chart is missing, not the whole page.
      return { default: () => null };
    }
  }) as unknown as ComponentType<P>;
  return function DeferredChart(props: P) {
    const height = 'height' in props && typeof props.height === 'number' ? props.height : defaultHeight;
    return (
      <Suspense fallback={<Skeleton className="w-full rounded-2xl" style={{ height }} />}>
        <Chart {...props} />
      </Suspense>
    );
  };
}

const farmCharts = () => import('@/components/charts/FarmCharts');
export const DualWaveAreaChart = deferred(() => farmCharts().then((m) => m.DualWaveAreaChart), 220);
export const PeakSplineAreaChart = deferred(() => farmCharts().then((m) => m.PeakSplineAreaChart), 210);
export const BotanicalDonutChart = deferred(() => farmCharts().then((m) => m.BotanicalDonutChart), 185);
export const FarmHardwareNodesPanel = deferred(() => import('@/components/charts/FarmHardwareNodesPanel').then((m) => m.FarmHardwareNodesPanel), 420);
export const SensorTelemetryCharts = deferred(() => import('@/components/charts/SensorTelemetryCharts').then((m) => m.SensorTelemetryCharts), 420);
