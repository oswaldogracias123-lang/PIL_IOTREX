import { lazy, Suspense, useState, type ComponentType } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { Coins, LayoutDashboard, Map, Menu, Sparkles } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { AppSidebar } from '@/components/layout/AppSidebar';
import { AppHeader } from '@/components/layout/AppHeader';
import { AppNotice } from '@/components/layout/AppNotice';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { WhatsAppSync } from '@/lib/whatsapp';

/** Comes after the page itself. Without a connection the button is missing, but the page works. */
const AskIotrexVoice = lazy<ComponentType>(() =>
  import('@/components/AskIotrexVoice').then(
    (m) => ({ default: m.AskIotrexVoice }),
    () => ({ default: () => null })
  )
);

const MOBILE_BOTTOM_TABS = [
  { to: '/dashboard', labelKey: 'nav.dashboard', icon: LayoutDashboard },
  { to: '/farms', labelKey: 'nav.farms', icon: Map },
  { to: '/intelligence', labelKey: 'nav.intelligence', icon: Sparkles },
  { to: '/finance', labelKey: 'nav.finance', icon: Coins },
] as const;

function PageLoading() {
  return (
    <div className="space-y-5" aria-busy="true">
      <Skeleton className="h-9 w-56 rounded-xl" />
      <div className="grid gap-5 sm:grid-cols-3">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-3xl" />)}
      </div>
      <Skeleton className="h-64 rounded-3xl" />
    </div>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  const location = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="relative flex min-h-dvh w-full max-w-[100vw] overflow-x-hidden bg-[#F4F5F2] text-foreground">
      {/* Floating Emura-Style Desktop / Laptop Collapsible Sidebar Rail */}
      <div className="hidden lg:flex lg:sticky lg:top-0 lg:h-dvh shrink-0 p-3 pr-0">
        <div className="h-full overflow-hidden rounded-3xl border border-[#EAEBE6] bg-white shadow-[0_2px_18px_-6px_rgba(20,30,22,0.06)]">
          <AppSidebar
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          />
        </div>
      </div>

      {/* Mobile & Tablet Navigation Drawer */}
      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" className="w-[280px] max-w-[85vw] p-0">
          <SheetTitle className="sr-only">IOTREX Navigation</SheetTitle>
          <AppSidebar collapsed={false} mobile onNavigate={() => setMobileMenuOpen(false)} />
        </SheetContent>
      </Sheet>

      {/* Main Content Area */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <AppHeader onOpenMobileMenu={() => setMobileMenuOpen(true)} />
        <AppNotice />
        <main className="mx-auto w-full max-w-[1560px] flex-1 px-3 py-3 pb-28 sm:px-5 sm:py-4 md:pb-8 lg:px-6 xl:px-7">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            >
              {/* The menu stays on the screen while the code of a page loads. */}
              <Suspense fallback={<PageLoading />}>
                <Outlet />
              </Suspense>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Floating Frosted Pill Mobile Dock */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed bottom-3 inset-x-3 z-40 flex items-center justify-around rounded-full border border-[#EAEBE6] bg-white/92 px-2 py-1.5 shadow-[0_12px_32px_-8px_rgba(20,30,22,0.18)] backdrop-blur-xl md:hidden"
      >
        {MOBILE_BOTTOM_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = location.pathname === tab.to || location.pathname.startsWith(`${tab.to}/`);
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={cn(
                'relative flex min-w-[60px] flex-col items-center gap-0.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-colors',
                isActive ? 'text-white' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {isActive ? (
                <motion.span
                  layoutId="mobile-dock-active"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-full bg-[#14532D] shadow-xs"
                />
              ) : null}
              <Icon className="relative z-10 h-4 w-4" />
              <span className="relative z-10 max-w-[68px] truncate">{t(tab.labelKey)}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex min-w-[54px] flex-col items-center gap-0.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
        >
          <Menu className="h-4 w-4" />
          <span>{t('nav.more')}</span>
        </button>
      </nav>

      <WhatsAppSync />
      <Suspense fallback={null}>
        <AskIotrexVoice />
      </Suspense>
    </div>
  );
}
