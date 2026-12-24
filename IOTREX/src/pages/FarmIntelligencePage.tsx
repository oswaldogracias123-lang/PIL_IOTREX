import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Bot, CloudSun, FlaskConical, Stethoscope } from 'lucide-react';
import { AnimatedTabs, BlurText, PageReveal } from '@/components/ui/craft';
import { AgentsPage } from '@/pages/AgentsPage';
import { CropDoctorPage } from '@/pages/CropDoctorPage';
import { SoilIntelligencePage } from '@/pages/SoilIntelligencePage';
import { WeatherIntelligencePage } from '@/pages/WeatherIntelligencePage';

const TABS = ['agents', 'doctor', 'soil', 'weather'] as const;
type IntelligenceTab = (typeof TABS)[number];

export function FarmIntelligencePage() {
  const { t } = useTranslation();
  // Kept in the address, so other pages and the voice assistant can open a tab directly.
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((name) => name === params.get('tab')) ?? 'agents';
  const setTab = (next: IntelligenceTab) => setParams({ tab: next }, { replace: true });

  return (
    <PageReveal className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/80 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">
            <BlurText text={t('pages.intelligenceTitle')} />
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('pages.intelligenceSubtitle')}</p>
        </div>

        <AnimatedTabs
          layoutId="intelligence-tabs"
          activeTab={tab}
          onChange={setTab}
          tabs={[
            { id: 'agents', label: t('pages.tabAgents'), icon: Bot },
            { id: 'doctor', label: t('pages.tabDoctor'), icon: Stethoscope },
            { id: 'soil', label: t('pages.tabSoil'), icon: FlaskConical },
            { id: 'weather', label: t('pages.tabWeather'), icon: CloudSun },
          ]}
        />
      </div>

      {tab === 'agents' ? <AgentsPage /> : null}
      {tab === 'doctor' ? <CropDoctorPage /> : null}
      {tab === 'soil' ? <SoilIntelligencePage /> : null}
      {tab === 'weather' ? <WeatherIntelligencePage /> : null}
    </PageReveal>
  );
}
