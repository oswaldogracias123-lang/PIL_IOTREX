import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, ChevronLeft, ChevronRight, Leaf, Radio } from 'lucide-react';
import { IOTREX_NAV_GROUPS } from '@/config/navigation';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useFarmContext } from '@/context/FarmContext';

interface AppSidebarProps {
  collapsed: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
  mobile?: boolean;
}

export function AppSidebar({
  collapsed,
  onToggleCollapse,
  onNavigate,
  mobile = false,
}: AppSidebarProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const { sensorMode } = useFarmContext();
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);

  const toggleGroup = (id: string) => {
    setClosedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <aside
      className={cn(
        'flex h-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-all duration-200',
        mobile ? 'w-full' : collapsed ? 'w-[72px]' : 'w-[264px]'
      )}
    >
      {/* Brand Header */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-sidebar-border/80 px-4">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#14532d] to-[#15803d] text-primary-foreground shadow-sm ring-1 ring-emerald-700/20">
            <Leaf className="h-4.5 w-4.5" />
          </div>
          {!collapsed || mobile ? (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-display text-base font-bold tracking-tight text-foreground">
                  IOTREX
                </span>
              </div>
              <p className="truncate text-[11px] text-muted-foreground">{t('brand.subtitle')}</p>
            </div>
          ) : null}
        </div>

        {!mobile && onToggleCollapse ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </Button>
        ) : null}
      </div>

      {/* Navigation Groups */}
      <ScrollArea className="flex-1 px-2.5 py-3">
        <nav aria-label="Primary navigation" className="space-y-4">
          {IOTREX_NAV_GROUPS.map((group) => {
            const isClosed = !collapsed && closedGroups[group.id];
            return (
              <div key={group.id} className="space-y-1">
                {!collapsed || mobile ? (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    className="flex w-full items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground hover:text-foreground"
                  >
                    <span>{t(`navGroups.${group.id}`, group.label)}</span>
                    <ChevronDown
                      className={cn(
                        'h-3 w-3 transition-transform',
                        isClosed ? '-rotate-90' : 'rotate-0'
                      )}
                    />
                  </button>
                ) : (
                  <div className="mx-auto my-1 h-px w-6 bg-sidebar-border" />
                )}

                <AnimatePresence initial={false}>
                {!isClosed ? (
                  <motion.ul
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    onMouseLeave={() => setHoveredItemId(null)}
                    className="space-y-0.5 overflow-hidden"
                  >
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive =
                        location.pathname === item.path ||
                        location.pathname.startsWith(`${item.path}/`);
                      const isHovered = hoveredItemId === item.id;

                      const linkEl = (
                        <NavLink
                          to={item.path}
                          onClick={onNavigate}
                          onMouseEnter={() => setHoveredItemId(item.id)}
                          className={cn(
                            'group relative flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-colors',
                            collapsed && !mobile ? 'justify-center px-0' : '',
                            isActive
                              ? 'text-primary font-semibold'
                              : 'text-muted-foreground hover:text-foreground'
                          )}
                        >
                          {/* 21st.dev unlumen/sidebar-001 spring hover highlight */}
                          {isHovered && !isActive ? (
                            <motion.span
                              layoutId={mobile ? 'mobile-sidebar-hover' : 'desktop-sidebar-hover'}
                              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                              className="absolute inset-0 rounded-xl bg-emerald-950/[0.045]"
                            />
                          ) : null}

                          {/* Active elevated pill + glowing left indicator bar */}
                          {isActive ? (
                            <motion.span
                              layoutId={mobile ? 'mobile-sidebar-active' : 'desktop-sidebar-active'}
                              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                              className="absolute inset-0 rounded-xl border border-emerald-900/12 bg-white shadow-[0_2px_10px_-2px_rgba(20,83,45,0.14)]"
                            >
                              {!collapsed || mobile ? (
                                <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-gradient-to-b from-emerald-500 to-emerald-700 shadow-[0_0_8px_rgba(16,185,129,0.7)]" />
                              ) : null}
                            </motion.span>
                          ) : null}

                          <Icon
                            className={cn(
                              'relative z-10 h-4 w-4 shrink-0 transition-transform duration-200 group-hover:scale-110',
                              isActive ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground'
                            )}
                          />
                          {!collapsed || mobile ? (
                            <span className="relative z-10 flex-1 truncate">{t(item.titleKey, item.title)}</span>
                          ) : null}
                        </NavLink>
                      );

                      return (
                        <li key={item.id}>
                          {collapsed && !mobile ? (
                            <Tooltip>
                              <TooltipTrigger asChild>{linkEl}</TooltipTrigger>
                              <TooltipContent side="right" className="text-xs">
                                {t(item.titleKey, item.title)}
                              </TooltipContent>
                            </Tooltip>
                          ) : (
                            linkEl
                          )}
                        </li>
                      );
                    })}
                  </motion.ul>
                ) : null}
                </AnimatePresence>
              </div>
            );
          })}
        </nav>
      </ScrollArea>

      {/* Footer Sensor Connection Status */}
      <div className="shrink-0 border-t border-sidebar-border p-3">
        {!collapsed || mobile ? (
          <div className="rounded-lg border border-border/80 bg-card p-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Radio
                  className={cn(
                    'h-3.5 w-3.5',
                    sensorMode === 'B_CONNECTED' ? 'text-emerald-600' : 'text-zinc-400'
                  )}
                />
                {t('common.farmSensors')}
              </span>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-medium',
                  sensorMode === 'B_CONNECTED'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-zinc-100 text-zinc-600'
                )}
              >
                {sensorMode === 'B_CONNECTED' ? t('common.connected') : t('common.optional')}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {sensorMode === 'B_CONNECTED'
                ? t('common.sensorsConnectedMsg')
                : t('common.sensorsNotConnectedMsg')}
            </p>
          </div>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex justify-center">
                <Radio
                  className={cn(
                    'h-4 w-4',
                    sensorMode === 'B_CONNECTED' ? 'text-emerald-600' : 'text-zinc-400'
                  )}
                />
              </div>
            </TooltipTrigger>
            <TooltipContent side="right" className="text-xs">
              {sensorMode === 'B_CONNECTED'
                ? 'Farm sensors connected'
                : 'No farm sensors connected'}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </aside>
  );
}
