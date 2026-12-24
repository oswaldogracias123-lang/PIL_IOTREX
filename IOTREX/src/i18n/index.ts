import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { setPageLanguage } from '@/lib/autoTranslate';
import { isLangCode, type LangCode } from '@/lib/languages';
import { agentsText } from './agents';

export const LANG_STORAGE_KEY = 'iofarms_lang_v1';

const resources = {
  en: {
    translation: {
      agents: agentsText,
      brand: {
        product: 'IOTREX',
        subtitle: 'Agricultural Intelligence',
        motto: 'Observe the farm. Understand the changes. Locate the problem.',
        tagline: 'Observe the farm. Understand the changes. Locate the problem. Guide the farmer.',
      },
      navGroups: {
        primary: 'YOUR FARM',
        'business-records': 'RECORDS & ALERTS',
      },
      nav: {
        dashboard: 'Overview',
        farms: 'My Farms',
        intelligence: 'Farm Intelligence',
        crops: 'Crop Management',
        finance: 'Finance',
        reports: 'Reports & History',
        notifications: 'Alerts & Notifications',
        settings: 'Settings & Profile',
        more: 'More',
      },
      common: {
        searchPlaceholder: 'Search…',
        searchDialogTitle: 'Go to a page',
        searchDialogInput: 'Search My Farms, Crop Doctor, Soil, Finance…',
        noMatchingPages: 'No matching pages found.',
        noFarmSelected: 'No Farm Selected',
        registerFarm: 'Register Farm',
        guidedSetup: 'Guided Farm Setup',
        switchAccount: 'Switch Account',
        signOut: 'Sign out',
        farmAccount: 'Farm Account',
        farmSensors: 'Farm Sensors',
        connected: 'Connected',
        optional: 'Optional',
        sensorsConnectedMsg: 'Connected field sensors are providing zone readings.',
        sensorsNotConnectedMsg: 'No farm sensor information is currently connected.',
      },
      dashboard: {
        greeting: 'Hi, {{name}}!',
        welcomeTitle: 'Hi, {{name}}! Welcome to IOTREX',
        welcomeSubtitle:
          'Register your first farm to unlock live local weather, thermal & vegetation zone maps, and daily AI crop guidance.',
        registerFirstFarm: 'Register Your First Farm',
        zonesNeedCheck: '{{count}} zone(s) may need a field check.',
        zonesNotAssessed: '{{count}} zone(s) have not been assessed yet.',
        operationsSmooth: 'Your farm operations are running smoothly today.',
        completed: 'Completed',
        scheduled: 'Scheduled',
        openFarmMap: 'Open Farm Map',
        highLow: 'High / Low',
        wind: 'Wind',
        humidity: 'Humidity',
        weatherUnavailable: 'Weather unavailable',
        loading: 'Loading…',
        zoneOverviewTitle: 'Zone & Field Overview',
        zoneOverviewSubtitle: 'Live breakdown across registered zones',
        mapLink: 'Map',
        activeZonesLabel: 'Active Zones',
        addZonesMsg: 'Add zones to track overview',
        healthy: 'Healthy',
        watch: 'Watch',
        needsCheck: 'Needs Check',
        newZone: 'New',
        aiAssistantTitle: 'AI Field Assistant',
        cropDoctorBadge: 'Crop Doctor',
        aiPrompt: 'What should I check on {{farm}} today?',
        prioritiesHeading: "Today's field priorities:",
        inspectZonePriority: 'Inspect {{zone}} for leaf or moisture stress.',
        allZonesSteady: 'All registered zones are steady right now.',
        upcomingIrrigation: '{{count}} scheduled irrigation run(s) upcoming.',
        uploadLeafTip: 'Upload a plant photo anytime to auto-identify crop issues.',
        askCropDoctorCta: 'Ask Crop Doctor or inspect a leaf photo…',
        costRevenueTitle: 'Cost & Revenue Trend',
        costRevenueSubtitle: 'Layered wave comparison of recorded farm revenue vs expenses over time',
        financeLedger: 'Finance Ledger',
        revenue: 'Revenue',
        expenses: 'Expenses',
        noFinanceTitle: 'No expenses or sales recorded yet',
        noFinanceSubtitle: 'Add your first farm expense or harvest sale to plot your live Cost & Revenue wave.',
        recordEntry: 'Record Entry',
        totalLandArea: 'Total Land Area',
        verifiedBoundary: 'Verified boundary',
        activeZones: 'Active Zones',
        healthyCount: '{{count}} healthy',
        fieldWork: 'Field Work',
        activitiesLogged: 'Activities logged',
        seasonBalance: 'Season Balance',
        netProfitLoss: 'Net profit / loss',
        harvestYieldTitle: 'Harvest Yield Analysis (kg)',
        irrigationTrendTitle: 'Irrigation Water Trend (L)',
        harvestYieldSubtitle: 'Recorded harvest quantities across dates with peak highlight',
        irrigationTrendSubtitle: 'Completed irrigation volumes across dates',
        harvestYieldSeries: 'Harvest Yield',
        waterAppliedSeries: 'Water Applied',
        noYieldTitle: 'No harvest or irrigation logs yet',
        noYieldSubtitle: 'Record harvests in Finance or completed irrigation runs in Reports.',
        openReports: 'Open Reports & Logs',
        cropAreaTitle: 'Crop Area Distribution',
        cropAreaSubtitle: 'Land share by crop across registered zones',
        totalArea: 'Total Area',
        noZonesAssigned: 'No zones assigned yet',
        noZonesAssignedSub: 'Zones and crop shares appear here once registered.',
        zoneHealthTasksTitle: 'Zone Health & Tasks',
        zoneHealthTasksSub: 'Status across your top zones',
        noZonesYet: 'No zones registered yet.',
        recentFieldWork: 'Recent Field Work',
        noActivitiesYet: 'No activities logged yet.',
      },
      pages: {
        intelligenceTitle: 'Farm Intelligence',
        intelligenceSubtitle: 'Clear crop health guidance, soil report insights, and local weather conditions for your farm.',
        tabDoctor: 'Crop Doctor & Risk',
        tabSoil: 'Soil Intelligence',
        tabWeather: 'Weather & Environment',
        tabAgents: 'AI Agents',
        financeTitle: 'Finance',
        financeSubtitle: 'Track farm expenses, harvest yields, crop sales, and season profitability in one place.',
        tabExpenses: 'Expenses',
        tabHarvest: 'Harvest & Revenue',
        reportsTitle: 'Reports & History',
        reportsSubtitle: 'Review farm performance, historical timelines, field activities, and irrigation records.',
        tabPerformance: 'Farm Performance',
        tabHistory: 'Farm History',
        tabActivities: 'Field Activities',
        tabIrrigation: 'Irrigation Logs',
      },
      settings: {
        title: 'Settings & Profile',
        subtitle: 'Manage your display language, measurement units, optional field sensors, and farm data backup.',
        regionalTitle: 'Regional & Measurement Preferences',
        regionalSubtitle: 'Choose your preferred display language, area unit, temperature unit, and currency.',
        languageLabel: 'Interface Language',
        languageHelp: 'Choose your preferred display language',
        areaLabel: 'Area Unit',
        areaHelp: 'Applied across farm & zone cards',
        tempLabel: 'Temperature Unit',
        tempHelp: 'Weather & climate readouts',
        currencyLabel: 'Currency',
        currencyHelp: 'Expense & harvest revenue records',
        sensorsTitle: 'Connected Field Sensors & Data Backup',
        sensorsSubtitle: 'Optional farm sensors can enrich zone insights. IOTREX works normally without sensors.',
        optionalSensors: 'Optional Field Sensors',
        sensorsOnMsg: 'Connected: Zone sensor readings are enabled where sensors are placed.',
        sensorsOffMsg: 'Not connected: Using satellite imagery, weather, soil reports, and field records.',
        exportTitle: 'Export Your Farm Data',
        exportHelp: 'Download a private JSON backup of your registered farm boundaries, zones, and preferences.',
        exportBtn: 'Export Farm Backup (JSON)',
      },
    },
  },
};

function getSavedLanguage(): LangCode {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (isLangCode(saved)) return saved;
  } catch {
    // ignore
  }
  return 'en';
}

/** Menus and main pages. All other texts are in ./pages, and autoTranslate.ts puts them on the page. */
const WRITTEN: Partial<Record<string, () => Promise<{ default: object }>>> = {
  hi: () => import('./hi'),
  mr: () => import('./mr'),
};

/** Settled when the texts of the saved language are there, so the page does not start in English first. */
export const i18nReady = i18n.use(initReactI18next).use({
  type: 'backend' as const,
  init: () => undefined,
  read: (language: string, _namespace: string, done: (error: unknown, texts: object | null) => void) => {
    const load = WRITTEN[language];
    if (!load) return done(null, {});
    return void load().then((file) => done(null, file.default), (error: unknown) => done(error, null));
  },
}).init({
  resources,
  // English is in `resources`, the others come from the loader above.
  partialBundledLanguages: true,
  react: { useSuspense: false },
  lng: getSavedLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

i18n.on('languageChanged', (lng) => {
  void setPageLanguage(lng);
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lng);
  } catch {
    // ignore
  }
});

// The saved language is set before the listener above exists.
void setPageLanguage(getSavedLanguage());

export default i18n;
