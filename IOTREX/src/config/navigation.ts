import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  Coins,
  FileBarChart2,
  LayoutDashboard,
  Map,
  Settings,
  Sparkles,
  Sprout,
} from 'lucide-react';

export interface NavItem {
  id: string;
  number: string;
  titleKey: string;
  title: string;
  path: string;
  icon: LucideIcon;
  description: string;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

/**
 * Final 8-item farmer-friendly navigation.
 * No separate Farm Operations page; no technical phase labels.
 */
export const IOTREX_NAV_GROUPS: NavGroup[] = [
  {
    id: 'primary',
    label: 'YOUR FARM',
    items: [
      {
        id: 'overview',
        number: '01',
        titleKey: 'nav.dashboard',
        title: 'Overview',
        path: '/dashboard',
        icon: LayoutDashboard,
        description: 'What is happening on your farm today and what to do next',
      },
      {
        id: 'my-farms',
        number: '02',
        titleKey: 'nav.farms',
        title: 'My Farms',
        path: '/farms',
        icon: Map,
        description: 'Interactive farm map, registered zones, heat & crop-condition layers',
      },
      {
        id: 'farm-intelligence',
        number: '03',
        titleKey: 'nav.intelligence',
        title: 'Farm Intelligence',
        path: '/intelligence',
        icon: Sparkles,
        description: 'Crop Doctor, crop risk guidance, soil & environmental insights',
      },
      {
        id: 'crop-management',
        number: '04',
        titleKey: 'nav.crops',
        title: 'Crop Management',
        path: '/crops',
        icon: Sprout,
        description: 'Crop cycles, varieties, growth stages, calendar & rotation',
      },
    ],
  },
  {
    id: 'business-records',
    label: 'RECORDS & ALERTS',
    items: [
      {
        id: 'finance',
        number: '05',
        titleKey: 'nav.finance',
        title: 'Finance',
        path: '/finance',
        icon: Coins,
        description: 'Expenses, harvest records, sales revenue & crop profitability',
      },
      {
        id: 'reports-history',
        number: '06',
        titleKey: 'nav.reports',
        title: 'Reports & History',
        path: '/reports',
        icon: FileBarChart2,
        description: 'Farm performance, crop & activity history, and historical zone views',
      },
      {
        id: 'alerts',
        number: '07',
        titleKey: 'nav.notifications',
        title: 'Alerts & Notifications',
        path: '/notifications',
        icon: Bell,
        description: 'Important crop risks, unusual changes, inspection tips & reminders',
      },
      {
        id: 'settings',
        number: '08',
        titleKey: 'nav.settings',
        title: 'Settings & Profile',
        path: '/settings',
        icon: Settings,
        description: 'Account, farmer profile, language, units & connected services',
      },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItem[] = IOTREX_NAV_GROUPS.flatMap((g) => g.items);

export function findNavItemByPath(pathname: string): NavItem | undefined {
  return ALL_NAV_ITEMS.find((item) => pathname === item.path || pathname.startsWith(`${item.path}/`));
}
