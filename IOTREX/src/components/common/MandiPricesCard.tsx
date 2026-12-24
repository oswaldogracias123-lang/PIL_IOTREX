import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiRequest } from '@/lib/apiClient';
import { localDateString } from '@/lib/date';
import { cn } from '@/lib/utils';
import type { FarmSummary } from '@/types/iotrex';

interface MandiPrice {
  market: string;
  district: string;
  variety: string;
  date: string;
  min_per_quintal: number;
  max_per_quintal: number;
  usual_per_quintal: number;
}

interface MandiReport {
  commodity: string;
  state: string;
  latest_date: string;
  /** The first `district_matches` prices are from the farm's own district. */
  district_matches: number;
  prices: MandiPrice[];
}

const ROWS_SHOWN = 8;
const OLD_AFTER_DAYS = 3;

const PROBLEMS: Record<string, string> = {
  MARKET_NOT_CONFIGURED:
    'Mandi prices are not set up on this server yet. Add DATA_GOV_API_KEY to server/.env and restart the server.',
  MARKET_KEY_REJECTED: 'data.gov.in did not accept the API key set on the server.',
  MARKET_BUSY: 'The price service has reached its limit. Try again later.',
  VALIDATION_ERROR:
    'Prices can only be looked up for a crop and state written in letters. Check them in your farm details.',
};

const rupees = (value: number) => `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const perKg = (quintal: number) => rupees(quintal / 100);

export function MandiPricesCard({ farm, crops }: { farm: FarmSummary; crops: string[] }) {
  const [picked, setPicked] = useState('');
  const [showAll, setShowAll] = useState(false);
  const crop = crops.includes(picked) ? picked : (crops[0] ?? '');

  const { data, isFetching, refetch } = useQuery({
    queryKey: ['mandi-prices', crop, farm.state, farm.district],
    queryFn: () =>
      apiRequest<MandiReport | null>(
        `/market/prices?${new URLSearchParams({ crop, state: farm.state, district: farm.district })}`
      ),
    enabled: crop !== '',
    staleTime: 30 * 60_000,
  });

  const report = data?.success ? data.data : null;
  const rows = report ? (showAll ? report.prices : report.prices.slice(0, ROWS_SHOWN)) : [];
  const ageDays = report
    ? Math.round((Date.parse(localDateString()) - Date.parse(report.latest_date)) / 86_400_000)
    : 0;

  return (
    <Card className="border-border/80">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Store className="h-4 w-4 text-primary" /> Mandi Prices
            </CardTitle>
            <CardDescription>
              Wholesale prices reported by mandis in {farm.state || 'your state'}. Source: AGMARKNET, data.gov.in.
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" className="rounded-full" disabled={!crop || isFetching} onClick={() => void refetch()}>
            <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', isFetching && 'animate-spin')} /> Refresh
          </Button>
        </div>
        {crops.length > 1 ? (
          <div className="flex flex-wrap gap-2 pt-1">
            {crops.map((name) => (
              <Button
                key={name}
                size="sm"
                variant={name === crop ? 'default' : 'outline'}
                className="h-7 rounded-full px-3 text-xs"
                aria-pressed={name === crop}
                onClick={() => {
                  setPicked(name);
                  setShowAll(false);
                }}
              >
                {name}
              </Button>
            ))}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3 text-sm" aria-live="polite">
        {!crop ? <p className="text-muted-foreground">Add a crop to one of your zones to see its mandi price.</p> : null}
        {crop && !data ? <p className="text-muted-foreground">Loading prices for {crop}…</p> : null}
        {data && !data.success ? (
          <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            {PROBLEMS[data.error?.code ?? ''] ?? 'Mandi prices could not be loaded right now. Try again in a moment.'}
          </p>
        ) : null}
        {data?.success && !report ? (
          <p className="text-muted-foreground">
            No mandi in {farm.state} has reported a price for {crop} in the latest government data.
          </p>
        ) : null}
        {report ? (
          <>
            {ageDays > OLD_AFTER_DAYS ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                These prices are {ageDays} days old. Ask your mandi for today&apos;s price before selling.
              </p>
            ) : null}
            {report.district_matches === 0 ? (
              <p className="text-xs text-muted-foreground">
                No mandi in {farm.district || 'your district'} reported {report.commodity}, so other districts are shown.
              </p>
            ) : null}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-right text-sm tabular-nums">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-2 text-left font-medium">Mandi</th>
                    <th className="text-left font-medium">Variety</th>
                    <th className="text-left font-medium">Date</th>
                    <th className="font-medium">Lowest / kg</th>
                    <th className="font-medium">Highest / kg</th>
                    <th className="font-medium">Usual / kg</th>
                    <th className="font-medium">Usual / quintal</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p, i) => (
                    <tr
                      key={`${p.market}-${p.variety}`}
                      className={cn('border-b last:border-0', i < report.district_matches && 'bg-emerald-50/60')}
                    >
                      <td className="py-2 text-left">
                        <span className="font-medium">{p.market}</span>{' '}
                        <span className="text-xs text-muted-foreground">{p.district}</span>
                      </td>
                      <td className="text-left text-xs">{p.variety || '—'}</td>
                      <td className="text-left text-xs">{p.date}</td>
                      <td>{perKg(p.min_per_quintal)}</td>
                      <td>{perKg(p.max_per_quintal)}</td>
                      <td className="font-semibold">{perKg(p.usual_per_quintal)}</td>
                      <td className="text-muted-foreground">{rupees(p.usual_per_quintal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {report.prices.length > ROWS_SHOWN ? (
              <Button size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)}>
                {showAll ? 'Show fewer' : `Show all ${report.prices.length}`}
              </Button>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {report.district_matches > 0 ? 'Mandis in your district are highlighted. ' : ''}The price you get depends on
              quality and mandi charges.
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
