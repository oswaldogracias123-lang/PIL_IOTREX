import { PageHeader } from '@/components/layout/PageHeader';
import { ClassificationBadge } from '@/components/common/StatusBadge';
import { DataFreshness } from '@/components/common/DataFreshness';
import { UncertaintyBanner } from '@/components/common/UncertaintyBanner';
import { EmptyState } from '@/components/common/States';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useFarmContext } from '@/context/FarmContext';
import type { DataFreshnessStatus, UncertaintyCode } from '@/types/iotrex';
import { findNavItemByPath } from '@/config/navigation';
import { useLocation, useNavigate } from 'react-router-dom';

interface ModuleMeta {
  group: string;
  primaryCta: string;
  freshnessSource: string;
  freshnessStatus: DataFreshnessStatus;
  uncertainty?: UncertaintyCode;
  capabilities: string[];
}

const MODULE_META: Record<string, ModuleMeta> = {
  '/farms': {
    group: 'Farm Management',
    primaryCta: 'Create New Farm',
    freshnessSource: 'Farm Registry',
    freshnessStatus: 'insufficient_data',
    capabilities: [
      'Create, edit, archive, restore & delete farms with confirmation',
      'Multi-farm switching scoped across every module & map layer',
      'Farm detail drawer (sections, crops, alerts, observations, history)',
    ],
  },
  '/map': {
    group: 'Farm Management',
    primaryCta: 'Draw Farm Boundary',
    freshnessSource: 'PostGIS Spatial Layer',
    freshnessStatus: 'insufficient_data',
    uncertainty: 'no_satellite_observation',
    capabilities: [
      'MapLibre GL JS + PostGIS geodesic area calculation & polygon validation',
      'Versioned farm boundaries & virtual sections (split, merge, history)',
      '16 managed map layers, 6 workspace modes & anomaly → Crop Doctor handoff',
    ],
  },
  '/crops': {
    group: 'Farm Management',
    primaryCta: 'Start Crop Cycle',
    freshnessSource: 'Crop Cycles',
    freshnessStatus: 'insufficient_data',
    capabilities: [
      'Non-destructive successive crop cycles per virtual section',
      'Configurable crop-specific growth stages (farmer-confirmed vs estimated)',
      'Cross-section & seasonal comparison with unit-safe yield metrics',
    ],
  },
  '/soil': {
    group: 'Soil & Environment',
    primaryCta: 'Upload Soil Lab Report',
    freshnessSource: 'Soil Lab OCR',
    freshnessStatus: 'insufficient_data',
    uncertainty: 'soil_ocr_uncertain',
    capabilities: [
      'PDF/JPG/PNG upload with PaddleOCR extraction & unit preservation',
      'Mandatory farmer verification before saving as confirmed lab values',
      'GPS-tagged multi-sample records & crop-specific reference ranges',
    ],
  },
  '/weather': {
    group: 'Soil & Environment',
    primaryCta: 'Refresh Farm Forecast',
    freshnessSource: 'Open-Meteo API',
    freshnessStatus: 'unavailable',
    uncertainty: 'weather_unavailable',
    capabilities: [
      'Coordinate-scoped current conditions, hourly & daily forecasts',
      'Cached provider responses with explicit update timestamps',
      'Environmental risk context (water stress, waterlogging, wind, humidity)',
    ],
  },
  '/activities': {
    group: 'Farm Operations',
    primaryCta: 'Record Activity',
    freshnessSource: 'Activity Ledger',
    freshnessStatus: 'insufficient_data',
    capabilities: [
      'Calendar, Timeline & Table views across 12 agricultural activity types',
      'Section & crop-cycle linking with attachments and notes',
      'Linked expense integration with anti-double-counting protection',
    ],
  },
  '/irrigation': {
    group: 'Farm Operations',
    primaryCta: 'Log Irrigation',
    freshnessSource: 'Irrigation & sensors',
    freshnessStatus: 'not_connected',
    uncertainty: 'sensor_disconnected',
    capabilities: [
      'Schedules, completed & missed irrigation records with water volume',
      'Section-wise history and irrigation method tracking',
      'Optional read-only soil moisture, pump & water-level display',
    ],
  },
  '/expenses': {
    group: 'Farm Operations',
    primaryCta: 'Add Expense (INR)',
    freshnessSource: 'Expense Ledger',
    freshnessStatus: 'insufficient_data',
    capabilities: [
      '11 agricultural expense categories with bill attachments & vendor info',
      'INR default currency (configurable) with monthly, seasonal & crop summaries',
      'CSV / Excel export support',
    ],
  },
  '/harvest': {
    group: 'Farm Operations',
    primaryCta: 'Record Harvest',
    freshnessSource: 'Harvest & Sales',
    freshnessStatus: 'insufficient_data',
    capabilities: [
      'Harvest quantity, grade & remaining inventory tracking',
      'Multiple sales transactions per harvest without double-counting',
      'Revenue, recorded profit & yield/acre calculations',
    ],
  },
  '/analytics': {
    group: 'Reports & History',
    primaryCta: 'Generate Farm Report',
    freshnessSource: 'Analytics Engine',
    freshnessStatus: 'insufficient_data',
    uncertainty: 'historical_data_insufficient',
    capabilities: [
      'Recharts multi-domain analytics (Crop, Satellite, Soil, Weather, Ops, Finance)',
      'Clear units, source provenance & date-range/section/cycle filters',
      'CSV, Excel & PDF exports with observation dates and limitations',
    ],
  },
  '/history': {
    group: 'Reports & History',
    primaryCta: 'Filter Timeline',
    freshnessSource: 'Digital Twin History',
    freshnessStatus: 'insufficient_data',
    capabilities: [
      'Chronological ledger of boundary, section, crop, AI, alert & finance events',
      'Click-through to original evidence records & historical spatial versions',
      'Filter by date, event type, farm, section & crop',
    ],
  },
  '/notifications': {
    group: 'Account & Support',
    primaryCta: 'Mark All Read',
    freshnessSource: 'Alert Stream',
    freshnessStatus: 'insufficient_data',
    capabilities: [
      '12 notification categories including ORANGE & RED geographical area alerts',
      'Deep links directly to affected polygon, observation & IO Crop Doctor',
      'In-app notifications first; Email/Push/SMS/WhatsApp only when configured',
    ],
  },
};

export function ModuleWorkspacePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { activeFarm } = useFarmContext();
  const navItem = findNavItemByPath(location.pathname);
  const meta = MODULE_META[location.pathname] ?? MODULE_META['/farms'];

  return (
    <div className="space-y-6">
      <PageHeader
        pageNumber={navItem?.number}
        title={navItem?.title ?? 'IOTREX Module'}
        description={navItem?.description ?? ''}
        breadcrumbs={[
          { label: 'IOTREX', to: '/dashboard' },
          { label: meta.group },
          { label: navItem?.title ?? 'Workspace' },
        ]}
        badges={
          <>
            <ClassificationBadge classification="REAL" label="PHASE 1 SHELL" />
            <ClassificationBadge classification="PLANNED" label="UPCOMING" />
          </>
        }
        actions={
          <Button size="sm" onClick={() => navigate('/onboarding')}>
            {meta.primaryCta}
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <DataFreshness source={meta.freshnessSource} status={meta.freshnessStatus} />
        {activeFarm ? (
          <span className="rounded-full border border-border bg-card px-2.5 py-0.5 text-xs text-muted-foreground">
            Scoped to: <strong className="text-foreground">{activeFarm.name}</strong>
          </span>
        ) : null}
      </div>

      {meta.uncertainty ? <UncertaintyBanner code={meta.uncertainty} /> : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2 border-border/80">
          <CardHeader>
            <CardTitle className="text-base">Module Overview</CardTitle>
            <CardDescription>
              Insights appear automatically as farm records and observations become available.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-2.5 text-sm text-foreground">
              {meta.capabilities.map((cap) => (
                <li key={cap} className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <span>{cap}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <EmptyState
          icon={navItem?.icon}
          title={`No ${navItem?.title ?? 'module'} records yet`}
          description={`Connect Supabase & backend APIs in Phase 2+ to persist live ${navItem?.title?.toLowerCase() ?? 'farm'} records for ${activeFarm?.name ?? 'your farm'}.`}
          action={
            <Button variant="outline" size="sm" onClick={() => navigate('/dashboard')}>
              Back to Dashboard
            </Button>
          }
        />
      </div>
    </div>
  );
}
