import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  Globe,
  LogOut,
  MapPin,
  Menu,
  Plus,
  Search,
  Settings,
  Sparkles,
  User,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { isLangCode, LANG_CODES, languageInfo, languageLabel, type LangCode } from '@/lib/languages';
import { ALL_NAV_ITEMS } from '@/config/navigation';
import { useFarmContext } from '@/context/FarmContext';
import { useAuth } from '@/context/AuthContext';

interface AppHeaderProps {
  onOpenMobileMenu: () => void;
}

export function AppHeader({ onOpenMobileMenu }: AppHeaderProps) {
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const { farms, activeFarm, setActiveFarmId, formatArea } = useFarmContext();
  const { user, signOut } = useAuth();
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  const displayName =
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email?.split('@')[0] ||
    '';
  const initials = displayName
    ? displayName
        .split(/\s+/)
        .map((part) => part[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : '';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const filteredNav = ALL_NAV_ITEMS.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q)
    );
  });

  const language: LangCode = isLangCode(i18n.language) ? i18n.language : 'en';

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 bg-[#F4F5F2]/85 px-3 backdrop-blur-xl sm:px-5 lg:px-6 xl:px-7">
      {/* Left: Mobile Drawer + Emura Farm Pill Selector */}
      <div className="flex min-w-0 items-center gap-2.5">
        <Button
          variant="ghost"
          size="icon"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="h-9 w-9 shrink-0 rounded-full bg-white border border-[#EAEBE6] lg:hidden"
        >
          <Menu className="h-4.5 w-4.5" />
        </Button>

        <div className="flex min-w-0 items-center gap-2">
          <Link
            to="/dashboard"
            className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-full border border-[#EAEBE6] bg-white px-3 text-xs font-semibold text-[#14532D] shadow-[0_2px_10px_-4px_rgba(20,30,22,0.06)] transition-colors hover:bg-[#14532D] hover:text-white"
          >
            IOTREX
          </Link>
          {farms.length === 0 ? (
            <Button
              size="sm"
              onClick={() => navigate('/register-farm')}
              className="h-9 gap-1.5 rounded-full bg-[#14532D] px-4 text-xs font-semibold text-white shadow-xs hover:bg-[#166534]"
            >
              <Plus className="h-3.5 w-3.5" /> {t('common.registerFarm')}
            </Button>
          ) : (
            <div className="flex min-w-0 items-center gap-1.5 rounded-full border border-[#EAEBE6] bg-white pl-3 pr-1 py-0.5 shadow-[0_2px_10px_-4px_rgba(20,30,22,0.06)]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#14532D]" />
              <Select value={activeFarm?.id} onValueChange={setActiveFarmId}>
                <SelectTrigger className="h-8 w-[215px] min-w-0 shrink border-0 bg-transparent px-1 text-xs font-semibold shadow-none focus:ring-0">
                  <SelectValue placeholder={t('common.noFarmSelected')} />
                </SelectTrigger>
                <SelectContent className="rounded-2xl border-[#EAEBE6]">
                  {farms.map((farm) => (
                    <SelectItem key={farm.id} value={farm.id}>
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate font-medium">{farm.name}</span>
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {formatArea(farm.areaAcres)}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      </div>

      {/* Right: Emura Floating White Control Capsule */}
      <div className="flex shrink-0 items-center gap-1.5 rounded-full border border-[#EAEBE6] bg-white p-1 shadow-[0_2px_12px_-4px_rgba(20,30,22,0.07)]">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setSearchOpen(true)}
          className="hidden h-8 w-48 justify-between rounded-full bg-[#F4F5F2]/80 px-3 text-xs text-muted-foreground hover:bg-[#EBEEE8] md:inline-flex"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5" />
            {t('common.searchPlaceholder')}
          </span>
          <kbd className="rounded-full bg-white px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground shadow-2xs">
            ⌘K
          </kbd>
        </Button>

        <Button
          variant="ghost"
          size="icon"
          onClick={() => setSearchOpen(true)}
          aria-label="Search"
          className="h-8 w-8 rounded-full md:hidden"
        >
          <Search className="h-4 w-4" />
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Choose language"
              title="Choose language"
              className="h-8 gap-1 rounded-full px-2.5 text-xs font-semibold text-muted-foreground hover:bg-[#F4F5F2] hover:text-foreground"
            >
              <Globe className="h-3.5 w-3.5" />
              <span translate="no" className="max-w-20 truncate">{languageInfo(language).native}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-[70dvh] w-56 overflow-y-auto">
            <DropdownMenuRadioGroup value={language} onValueChange={(code) => void i18n.changeLanguage(code)}>
              {LANG_CODES.map((code) => (
                <DropdownMenuRadioItem key={code} value={code} translate="no">{languageLabel(code)}</DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          variant="ghost"
          size="icon"
          onClick={() => navigate('/notifications')}
          aria-label="Notifications"
          className="relative h-8 w-8 rounded-full hover:bg-[#F4F5F2]"
        >
          <Bell className="h-4 w-4 text-muted-foreground" />
        </Button>

        {!user ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/login')}
            aria-label="Sign In"
            className="h-8 gap-1.5 rounded-full bg-[#14532D] px-3.5 text-xs font-semibold text-white hover:bg-[#166534] hover:text-white"
          >
            <User className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sign In</span>
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-2 rounded-full bg-[#F4F5F2]/80 pl-1 pr-3 hover:bg-[#EBEEE8]"
              >
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-[#14532D] to-[#16A34A] text-[10px] font-bold text-white shadow-2xs">
                  {initials}
                </div>
                <span className="hidden max-w-[110px] truncate text-xs font-semibold text-foreground sm:inline">
                  {displayName}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 rounded-2xl border-[#EAEBE6]">
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col space-y-0.5">
                  <p className="text-sm font-semibold">{displayName}</p>
                  <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate('/register-farm')}>
                <Sparkles className="mr-2 h-4 w-4 text-primary" />
                {t('common.guidedSetup')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/settings')}>
                <Settings className="mr-2 h-4 w-4" />
                {t('nav.settings')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/login')}>
                <User className="mr-2 h-4 w-4" />
                {t('common.switchAccount')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  void signOut();
                  navigate('/login');
                }}
                className="text-destructive"
              >
                <LogOut className="mr-2 h-4 w-4" />
                {t('common.signOut')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Global Search Dialog */}
      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogContent className="max-w-lg overflow-hidden rounded-3xl border-[#EAEBE6] p-0">
          <DialogHeader className="border-b border-[#EAEBE6] px-5 py-3.5">
            <DialogTitle className="text-sm font-semibold">{t('common.searchDialogTitle')}</DialogTitle>
          </DialogHeader>
          <div className="p-4">
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('common.searchDialogInput')}
              className="mb-3 rounded-xl"
            />
            <div className="max-h-72 space-y-1 overflow-y-auto">
              {filteredNav.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      navigate(item.path);
                      setSearchOpen(false);
                      setQuery('');
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-[#F4F5F2]"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-primary">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">{item.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{item.description}</p>
                    </div>
                  </button>
                );
              })}
              {filteredNav.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No matching pages found.
                </p>
              ) : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </header>
  );
}
