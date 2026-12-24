import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Activity, BarChart3, Droplets, History } from 'lucide-react';
import { AnimatedTabs, BlurText, PageReveal } from '@/components/ui/craft';
import { FarmAnalyticsPage } from '@/pages/FarmAnalyticsPage';
import { FarmHistoryPage } from '@/pages/FarmHistoryPage';
import { FarmActivitiesPage } from '@/pages/FarmActivitiesPage';
import { IrrigationManagementPage } from '@/pages/IrrigationManagementPage';

const TABS = ['analytics', 'history', 'activities', 'irrigation'] as const;
type ReportsTab = (typeof TABS)[number];

export function ReportsHistoryPage() {
  const { t } = useTranslation();
  // Kept in the address, so other pages can open a tab directly.
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((name) => name === params.get('tab')) ?? 'analytics';
  const setTab = (next: ReportsTab) => setParams({ tab: next }, { replace: true });

  return (
    <PageReveal className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/80 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">
            <BlurText text={t('pages.reportsTitle')} />
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('pages.reportsSubtitle')}</p>
        </div>

        <AnimatedTabs
          layoutId="reports-tabs"
          activeTab={tab}
          onChange={setTab}
          tabs={[
            { id: 'analytics', label: t('pages.tabPerformance'), icon: BarChart3 },
            { id: 'history', label: t('pages.tabHistory'), icon: History },
            { id: 'activities', label: t('pages.tabActivities'), icon: Activity },
            { id: 'irrigation', label: t('pages.tabIrrigation'), icon: Droplets },
          ]}
        />
      </div>

      {tab === 'analytics' ? <FarmAnalyticsPage /> : null}
      {tab === 'history' ? <FarmHistoryPage /> : null}
      {tab === 'activities' ? <FarmActivitiesPage /> : null}
      {tab === 'irrigation' ? <IrrigationManagementPage /> : null}
    </PageReveal>
  );
}
