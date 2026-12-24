import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Coins, Wheat } from 'lucide-react';
import { AnimatedTabs, BlurText, PageReveal } from '@/components/ui/craft';
import { ExpenseManagementPage } from '@/pages/ExpenseManagementPage';
import { HarvestRevenuePage } from '@/pages/HarvestRevenuePage';

const TABS = ['expenses', 'harvest'] as const;
type FinanceTab = (typeof TABS)[number];

export function FinancePage() {
  const { t } = useTranslation();
  // Kept in the address, so other pages and the voice assistant can open a tab directly.
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((name) => name === params.get('tab')) ?? 'expenses';
  const setTab = (next: FinanceTab) => setParams({ tab: next }, { replace: true });

  return (
    <PageReveal className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/80 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">
            <BlurText text={t('pages.financeTitle')} />
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('pages.financeSubtitle')}</p>
        </div>

        <AnimatedTabs
          layoutId="finance-tabs"
          activeTab={tab}
          onChange={setTab}
          tabs={[
            { id: 'expenses', label: t('pages.tabExpenses'), icon: Coins },
            { id: 'harvest', label: t('pages.tabHarvest'), icon: Wheat },
          ]}
        />
      </div>

      {tab === 'expenses' ? <ExpenseManagementPage /> : null}
      {tab === 'harvest' ? <HarvestRevenuePage /> : null}
    </PageReveal>
  );
}
