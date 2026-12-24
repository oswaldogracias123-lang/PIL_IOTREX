/** The code of each page is a file of its own. This says how to load it, and loads it early when a visit is likely. */
export const pages = {
  dashboard: () => import('@/pages/DashboardPage'),
  myFarms: () => import('@/pages/MyFarmsPage'),
  farmIntelligence: () => import('@/pages/FarmIntelligencePage'),
  cropManagement: () => import('@/pages/CropManagementPage'),
  finance: () => import('@/pages/FinancePage'),
  reportsHistory: () => import('@/pages/ReportsHistoryPage'),
  notifications: () => import('@/pages/NotificationsPage'),
  settings: () => import('@/pages/SettingsPage'),
  farmRegistration: () => import('@/pages/FarmRegistrationPage'),
  formalCorrection: () => import('@/pages/FormalCorrectionPage'),
  auth: () => import('@/pages/AuthPages'),
  onboarding: () => import('@/pages/OnboardingPage'),
};

const PAGE_AT: Record<string, () => Promise<unknown>> = {
  '/': pages.dashboard,
  '/dashboard': pages.dashboard,
  '/farms': pages.myFarms,
  '/intelligence': pages.farmIntelligence,
  '/crops': pages.cropManagement,
  '/finance': pages.finance,
  '/reports': pages.reportsHistory,
  '/notifications': pages.notifications,
  '/settings': pages.settings,
  '/register-farm': pages.farmRegistration,
  '/login': pages.auth,
  '/register': pages.auth,
};

/** Starts loading a page. A page that is loaded already costs nothing. */
export function preloadPage(path: string) {
  // When it fails, opening the page tries again and shows the problem.
  void PAGE_AT[path]?.().catch(() => undefined);
}

/** Loads a page when the finger or mouse reaches a link to it, a moment before the click. */
export function preloadOnIntent() {
  const onIntent = (event: Event) => {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (link && link.origin === window.location.origin) preloadPage(link.pathname);
  };
  document.addEventListener('pointerover', onIntent, { passive: true });
  document.addEventListener('focusin', onIntent);
}
