import { useTranslation } from 'react-i18next';
import { Download, Globe, Radio, Ruler, Thermometer, Wallet } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PageReveal, SpotlightCard } from '@/components/ui/craft';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { localDateString } from '@/lib/date';
import { useFarmContext } from '@/context/FarmContext';
import { LANG_CODES, languageLabel } from '@/lib/languages';
import type { AreaUnit, TempUnit } from '@/types/iotrex';

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const {
    farms,
    areaUnit,
    setAreaUnit,
    tempUnit,
    setTempUnit,
    currency,
    setCurrency,
    sensorMode,
    setSensorMode,
  } = useFarmContext();

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      preferences: { language: i18n.language, areaUnit, tempUnit, currency },
      farms,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `iotrex-backup-${localDateString()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <PageReveal className="space-y-6">
      <PageHeader
        title={t('settings.title')}
        description={t('settings.subtitle')}
        breadcrumbs={[{ label: 'IOTREX', to: '/dashboard' }, { label: t('settings.title') }]}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <SpotlightCard>
          <CardHeader>
            <CardTitle className="text-base">{t('settings.regionalTitle')}</CardTitle>
            <CardDescription>{t('settings.regionalSubtitle')}</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-[#EAEBE6]">
            <div className="flex items-center justify-between gap-4 py-3.5 first:pt-0">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F4F5F2] text-primary">
                  <Globe className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{t('settings.languageLabel')}</p>
                  <p className="text-xs text-muted-foreground">{t('settings.languageHelp')}</p>
                </div>
              </div>
              <Select value={i18n.language} onValueChange={(lng) => void i18n.changeLanguage(lng)}>
                <SelectTrigger className="w-44 shrink-0 rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LANG_CODES.map((code) => (
                    <SelectItem key={code} value={code} translate="no">{languageLabel(code)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between gap-4 py-3.5">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F4F5F2] text-primary">
                  <Ruler className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{t('settings.areaLabel')}</p>
                  <p className="text-xs text-muted-foreground">{t('settings.areaHelp')}</p>
                </div>
              </div>
              <Select value={areaUnit} onValueChange={(v) => setAreaUnit(v as AreaUnit)}>
                <SelectTrigger className="w-44 shrink-0 rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="acres">Acres (ac)</SelectItem>
                  <SelectItem value="hectares">Hectares (ha)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between gap-4 py-3.5">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F4F5F2] text-primary">
                  <Thermometer className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{t('settings.tempLabel')}</p>
                  <p className="text-xs text-muted-foreground">{t('settings.tempHelp')}</p>
                </div>
              </div>
              <Select value={tempUnit} onValueChange={(v) => setTempUnit(v as TempUnit)}>
                <SelectTrigger className="w-44 shrink-0 rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="C">Celsius (°C)</SelectItem>
                  <SelectItem value="F">Fahrenheit (°F)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between gap-4 pt-3.5">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F4F5F2] text-primary">
                  <Wallet className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{t('settings.currencyLabel')}</p>
                  <p className="text-xs text-muted-foreground">{t('settings.currencyHelp')}</p>
                </div>
              </div>
              <Select value={currency} onValueChange={setCurrency}>
                <SelectTrigger className="w-44 shrink-0 rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="INR">INR (₹)</SelectItem>
                  <SelectItem value="USD">USD ($)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </SpotlightCard>

        <SpotlightCard className="justify-between">
          <div className="space-y-5">
            <CardHeader>
              <CardTitle className="text-base">{t('settings.sensorsTitle')}</CardTitle>
              <CardDescription>{t('settings.sensorsSubtitle')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#EAEBE6] bg-[#F4F5F2]/75 p-4">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-primary shadow-2xs ring-1 ring-[#EAEBE6]">
                    <Radio className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{t('settings.optionalSensors')}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      {sensorMode === 'B_CONNECTED'
                        ? t('settings.sensorsOnMsg')
                        : t('settings.sensorsOffMsg')}
                    </p>
                  </div>
                </div>
                <Switch
                  checked={sensorMode === 'B_CONNECTED'}
                  onCheckedChange={(checked) =>
                    setSensorMode(checked ? 'B_CONNECTED' : 'A_STANDALONE')
                  }
                />
              </div>

              <div className="rounded-2xl border border-[#EAEBE6] bg-[#F4F5F2]/55 p-4">
                <p className="text-sm font-semibold text-foreground">{t('settings.exportTitle')}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {t('settings.exportHelp')}
                </p>
                <div className="mt-3.5 flex flex-wrap gap-2.5">
                  <Button variant="outline" size="sm" className="rounded-full bg-white" onClick={handleExportJson}>
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    {t('settings.exportBtn')}
                  </Button>
                </div>
              </div>
            </CardContent>
          </div>
        </SpotlightCard>
      </div>
    </PageReveal>
  );
}
