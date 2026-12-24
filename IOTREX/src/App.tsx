import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider } from '@/context/AuthContext';
import { FarmProvider } from '@/context/FarmContext';
import { OperationsProvider } from '@/context/OperationsContext';
import { AppShell } from '@/components/layout/AppShell';
import { pages } from '@/lib/pages';

const DashboardPage = lazy(() => pages.dashboard().then((m) => ({ default: m.DashboardPage })));
const MyFarmsPage = lazy(() => pages.myFarms().then((m) => ({ default: m.MyFarmsPage })));
const FarmIntelligencePage = lazy(() => pages.farmIntelligence().then((m) => ({ default: m.FarmIntelligencePage })));
const CropManagementPage = lazy(() => pages.cropManagement().then((m) => ({ default: m.CropManagementPage })));
const FinancePage = lazy(() => pages.finance().then((m) => ({ default: m.FinancePage })));
const ReportsHistoryPage = lazy(() => pages.reportsHistory().then((m) => ({ default: m.ReportsHistoryPage })));
const NotificationsPage = lazy(() => pages.notifications().then((m) => ({ default: m.NotificationsPage })));
const SettingsPage = lazy(() => pages.settings().then((m) => ({ default: m.SettingsPage })));
const FarmRegistrationPage = lazy(() => pages.farmRegistration().then((m) => ({ default: m.FarmRegistrationPage })));
const FormalCorrectionPage = lazy(() => pages.formalCorrection().then((m) => ({ default: m.FormalCorrectionPage })));
const LoginPage = lazy(() => pages.auth().then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => pages.auth().then((m) => ({ default: m.RegisterPage })));
const OnboardingPage = lazy(() => pages.onboarding().then((m) => ({ default: m.OnboardingPage })));

function LegacyPathRedirect() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={`${pathname.replace(/^\/iofarms/, '') || '/'}${search}${hash}`} replace />;
}

function RouteFallback() {
  return (
    <div className="flex min-h-[280px] items-center justify-center rounded-3xl border border-[#EAEBE6] bg-white p-8 text-xs font-medium text-muted-foreground">
      Loading workspace…
    </div>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={150}>
        <AuthProvider>
          <FarmProvider>
            <OperationsProvider>
              <BrowserRouter>
                <Suspense fallback={<RouteFallback />}>
                  <Routes>
                  {/* Account & Onboarding Routes */}
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/onboarding" element={<OnboardingPage />} />

                  {/* Main 8-Section Farmer Application Shell */}
                  <Route element={<AppShell />}>
                    <Route path="/" element={<Navigate to="/dashboard" replace />} />

                    {/* 1. Overview */}
                    <Route path="/dashboard" element={<DashboardPage />} />

                    {/* 2. My Farms (Read-Only Satellite Intelligence Centerpiece) */}
                    <Route path="/farms" element={<MyFarmsPage />} />

                    {/* Dedicated Farm Registration & Formal Correction Workflows */}
                    <Route path="/register-farm" element={<FarmRegistrationPage />} />
                    <Route path="/corrections" element={<FormalCorrectionPage />} />

                    {/* 3. Farm Intelligence (Crop Doctor, Risk, Soil, Weather) */}
                    <Route path="/intelligence" element={<FarmIntelligencePage />} />

                    {/* 4. Crop Management */}
                    <Route path="/crops" element={<CropManagementPage />} />

                    {/* 5. Finance (Expenses, Harvest & Revenue) */}
                    <Route path="/finance" element={<FinancePage />} />

                    {/* 6. Reports & History (Analytics, History, Field Activities, Irrigation) */}
                    <Route path="/reports" element={<ReportsHistoryPage />} />

                    {/* 7. Alerts & Notifications */}
                    <Route path="/notifications" element={<NotificationsPage />} />

                    {/* 8. Settings & Profile */}
                    <Route path="/settings" element={<SettingsPage />} />

                    {/* Clean redirects for legacy links */}
                    <Route path="/map" element={<Navigate to="/farms" replace />} />
                    <Route path="/preview-farms" element={<Navigate to="/farms" replace />} />
                    <Route path="/crop-doctor" element={<Navigate to="/intelligence?tab=doctor" replace />} />
                    <Route path="/soil" element={<Navigate to="/intelligence?tab=soil" replace />} />
                    <Route path="/weather" element={<Navigate to="/intelligence?tab=weather" replace />} />
                    <Route path="/expenses" element={<Navigate to="/finance?tab=expenses" replace />} />
                    <Route path="/harvest" element={<Navigate to="/finance?tab=harvest" replace />} />
                    <Route path="/analytics" element={<Navigate to="/reports?tab=analytics" replace />} />
                    <Route path="/history" element={<Navigate to="/reports?tab=history" replace />} />
                    <Route path="/activities" element={<Navigate to="/reports?tab=activities" replace />} />
                    <Route path="/irrigation" element={<Navigate to="/reports?tab=irrigation" replace />} />
                  </Route>

                  {/* The app used to live under /iofarms */}
                  <Route path="/iofarms/*" element={<LegacyPathRedirect />} />
                  <Route path="*" element={<Navigate to="/dashboard" replace />} />
                </Routes>
                </Suspense>
              </BrowserRouter>
            </OperationsProvider>
          </FarmProvider>
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
