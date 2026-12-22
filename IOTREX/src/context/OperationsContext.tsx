import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadJson, newId, saveJson } from '@/lib/storage';

export const ACTIVITY_TYPES = [
  'Land preparation',
  'Sowing',
  'Fertiliser application',
  'Pesticide application',
  'Irrigation',
  'Weeding',
  'Pruning',
  'Soil testing',
  'Crop inspection',
  'Harvest',
  'Equipment maintenance',
  'Other',
] as const;

export const EXPENSE_CATEGORIES = [
  'Seeds',
  'Fertilisers',
  'Pesticides',
  'Labour',
  'Irrigation',
  'Electricity',
  'Fuel',
  'Equipment',
  'Maintenance',
  'Transportation',
  'Other',
] as const;

export interface FarmActivityRecord {
  id: string;
  farmId: string;
  sectionId: string;
  sectionName: string;
  type: (typeof ACTIVITY_TYPES)[number];
  date: string;
  quantity: string;
  unit: string;
  cost: number;
  linkedExpenseId: string | null;
  notes: string;
  recordedBy: string;
}

export interface IrrigationRecord {
  id: string;
  farmId: string;
  sectionId: string;
  sectionName: string;
  cropName: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  method: string;
  waterLiters: number;
  status: 'scheduled' | 'completed' | 'missed';
  cost: number;
  notes: string;
}

export interface ExpenseRecord {
  id: string;
  farmId: string;
  sectionName: string;
  cropName: string;
  date: string;
  category: (typeof EXPENSE_CATEGORIES)[number];
  amount: number;
  currency: string;
  vendor: string;
  paymentMethod: 'UPI' | 'Cash' | 'Bank Transfer' | 'Credit / Udhar';
  linkedActivityId: string | null;
  notes: string;
}

export interface HarvestRecord {
  id: string;
  farmId: string;
  sectionName: string;
  cropName: string;
  harvestDate: string;
  quantityKg: number;
  areaAcres: number;
  grade: 'Grade A' | 'Grade B' | 'Mixed';
  notes: string;
}

export interface SaleRecord {
  id: string;
  farmId: string;
  harvestId: string;
  cropName: string;
  buyer: string;
  market: string;
  quantitySoldKg: number;
  pricePerKg: number;
  revenue: number;
  currency: string;
  saleDate: string;
  paymentStatus: 'Paid' | 'Pending' | 'Partial';
  notes: string;
}

interface OperationsStoreState {
  activities: FarmActivityRecord[];
  irrigations: IrrigationRecord[];
  expenses: ExpenseRecord[];
  harvests: HarvestRecord[];
  sales: SaleRecord[];
}

interface OperationsContextValue extends OperationsStoreState {
  addActivity: (
    rec: Omit<FarmActivityRecord, 'id' | 'linkedExpenseId'>,
    currency: string,
    createLinkedExpense?: boolean
  ) => void;
  deleteActivity: (id: string) => void;
  addIrrigation: (rec: Omit<IrrigationRecord, 'id'>) => void;
  updateIrrigationStatus: (id: string, status: IrrigationRecord['status']) => void;
  deleteIrrigation: (id: string) => void;
  addExpense: (rec: Omit<ExpenseRecord, 'id' | 'linkedActivityId'>) => void;
  deleteExpense: (id: string) => void;
  addHarvest: (rec: Omit<HarvestRecord, 'id'>) => void;
  deleteHarvest: (id: string) => void;
  addSale: (rec: Omit<SaleRecord, 'id' | 'revenue'>) => { ok: boolean; error?: string };
  deleteSale: (id: string) => void;
  getRemainingHarvestKg: (harvestId: string) => number;
}

const STORAGE_KEY = 'iofarms_operations_store_v2';

const _SEED_STATE: OperationsStoreState = {
  activities: [
    {
      id: 'act-1',
      farmId: 'farm-demo-nashik-01',
      sectionId: 'sec-nashik-a',
      sectionName: 'Section A — North Tomato',
      type: 'Fertiliser application',
      date: '2026-11-18',
      quantity: '25',
      unit: 'kg',
      cost: 1850,
      linkedExpenseId: 'exp-1',
      notes: 'NPK 19:19:19 drip fertigation split dose (Demo)',
      recordedBy: 'Oswaldo Gracias',
    },
    {
      id: 'act-2',
      farmId: 'farm-demo-nashik-01',
      sectionId: 'sec-nashik-b',
      sectionName: 'Section B — East Vineyard',
      type: 'Pruning',
      date: '2026-11-24',
      quantity: '4',
      unit: 'labour-days',
      cost: 2400,
      linkedExpenseId: 'exp-2',
      notes: 'Canopy thinning for airflow (Demo)',
      recordedBy: 'Oswaldo Gracias',
    },
  ],
  irrigations: [
    {
      id: 'irr-1',
      farmId: 'farm-demo-nashik-01',
      sectionId: 'sec-nashik-a',
      sectionName: 'Section A — North Tomato',
      cropName: 'Tomato',
      date: '2026-12-05',
      startTime: '06:30',
      durationMinutes: 45,
      method: 'Drip Irrigation',
      waterLiters: 1800,
      status: 'completed',
      cost: 120,
      notes: 'Morning cycle completed (Demo)',
    },
    {
      id: 'irr-2',
      farmId: 'farm-demo-nashik-01',
      sectionId: 'sec-nashik-b',
      sectionName: 'Section B — East Vineyard',
      cropName: 'Grapes',
      date: '2026-12-07',
      startTime: '07:00',
      durationMinutes: 60,
      method: 'Inline Drip',
      waterLiters: 2600,
      status: 'scheduled',
      cost: 0,
      notes: 'Scheduled morning run (Demo)',
    },
  ],
  expenses: [
    {
      id: 'exp-1',
      farmId: 'farm-demo-nashik-01',
      sectionName: 'Section A — North Tomato',
      cropName: 'Tomato',
      date: '2026-11-18',
      category: 'Fertilisers',
      amount: 1850,
      currency: 'INR',
      vendor: 'Nashik Krishi Seva Kendra',
      paymentMethod: 'UPI',
      linkedActivityId: 'act-1',
      notes: 'Linked from activity act-1 (no double-count)',
    },
    {
      id: 'exp-2',
      farmId: 'farm-demo-nashik-01',
      sectionName: 'Section B — East Vineyard',
      cropName: 'Grapes',
      date: '2026-11-24',
      category: 'Labour',
      amount: 2400,
      currency: 'INR',
      vendor: 'Local Pruning Crew',
      paymentMethod: 'Cash',
      linkedActivityId: 'act-2',
      notes: '4 workers × ₹600',
    },
    {
      id: 'exp-3',
      farmId: 'farm-demo-nashik-01',
      sectionName: 'Section A — North Tomato',
      cropName: 'Tomato',
      date: '2026-10-12',
      category: 'Seeds',
      amount: 3200,
      currency: 'INR',
      vendor: 'Mahabeej Certified Dealer',
      paymentMethod: 'UPI',
      linkedActivityId: null,
      notes: 'Arka Rakshak certified seedlings',
    },
  ],
  harvests: [
    {
      id: 'har-1',
      farmId: 'farm-demo-nashik-01',
      sectionName: 'Section A — North Tomato',
      cropName: 'Tomato',
      harvestDate: '2026-12-02',
      quantityKg: 1200,
      areaAcres: 1.48,
      grade: 'Grade A',
      notes: 'First picking — firm fruit quality (Demo)',
    },
  ],
  sales: [
    {
      id: 'sal-1',
      farmId: 'farm-demo-nashik-01',
      harvestId: 'har-1',
      cropName: 'Tomato',
      buyer: 'Pimpalgaon APMC Trader',
      market: 'Nashik APMC',
      quantitySoldKg: 850,
      pricePerKg: 28,
      revenue: 23800,
      currency: 'INR',
      saleDate: '2026-12-03',
      paymentStatus: 'Paid',
      notes: 'First lot sold (350 kg remaining in stock)',
    },
  ],
};

const EMPTY_STATE: OperationsStoreState = {
  activities: [],
  irrigations: [],
  expenses: [],
  harvests: [],
  sales: [],
};

const isStoredState = (value: unknown): value is Partial<OperationsStoreState> =>
  typeof value === 'object' &&
  value !== null &&
  Object.keys(EMPTY_STATE).every((key) => {
    const list = (value as Record<string, unknown>)[key];
    return list === undefined || Array.isArray(list);
  });

function loadInitial(): OperationsStoreState {
  return { ...EMPTY_STATE, ...loadJson(STORAGE_KEY, isStoredState, EMPTY_STATE) };
}

export function exportRowsToCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (val: string | number) => {
    const text = String(val ?? '');
    // Spreadsheets run text cells that start with these characters as formulas.
    const str = typeof val === 'string' && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\r\n]/.test(str)
      ? `"${str.replace(/"/g, '""')}"`
      : str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

const OperationsContext = createContext<OperationsContextValue | null>(null);

export function OperationsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<OperationsStoreState>(loadInitial);

  useEffect(() => {
    saveJson(STORAGE_KEY, state);
  }, [state]);

  // Take over changes made in another tab, otherwise this tab's next save would undo them.
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) setState(loadInitial());
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const getRemainingHarvestKg = (harvestId: string) => {
    const harvest = state.harvests.find((h) => h.id === harvestId);
    if (!harvest) return 0;
    const sold = state.sales
      .filter((s) => s.harvestId === harvestId)
      .reduce((acc, s) => acc + s.quantitySoldKg, 0);
    return Math.max(0, harvest.quantityKg - sold);
  };

  const addActivity: OperationsContextValue['addActivity'] = (rec, currency, createLinkedExpense = true) => {
    const actId = newId('act');
    const shouldLink = createLinkedExpense && rec.cost > 0;
    const expId = shouldLink ? newId('exp') : null;

    setState((prev) => ({
      ...prev,
      activities: [{ ...rec, id: actId, linkedExpenseId: expId }, ...prev.activities],
      expenses: shouldLink && expId
        ? [
            {
              id: expId,
              farmId: rec.farmId,
              sectionName: rec.sectionName,
              cropName: rec.type,
              date: rec.date,
              category:
                rec.type === 'Fertiliser application'
                  ? 'Fertilisers'
                  : rec.type === 'Pesticide application'
                    ? 'Pesticides'
                    : rec.type === 'Irrigation'
                      ? 'Irrigation'
                      : rec.type === 'Equipment maintenance'
                        ? 'Maintenance'
                        : 'Labour',
              amount: rec.cost,
              currency,
              vendor: 'Linked from Farm Activity',
              paymentMethod: 'UPI',
              linkedActivityId: actId,
              notes: rec.notes || `Auto-linked from ${rec.type}`,
            },
            ...prev.expenses,
          ]
        : prev.expenses,
    }));
  };

  const deleteActivity = (id: string) => {
    setState((prev) => ({
      ...prev,
      activities: prev.activities.filter((a) => a.id !== id),
      // The money was still spent, so the expense stays and only loses its link.
      expenses: prev.expenses.map((e) => (e.linkedActivityId === id ? { ...e, linkedActivityId: null } : e)),
    }));
  };

  const addIrrigation: OperationsContextValue['addIrrigation'] = (rec) => {
    setState((prev) => ({
      ...prev,
      irrigations: [{ ...rec, id: newId('irr') }, ...prev.irrigations],
    }));
  };

  const updateIrrigationStatus = (id: string, status: IrrigationRecord['status']) => {
    setState((prev) => ({
      ...prev,
      irrigations: prev.irrigations.map((i) => (i.id === id ? { ...i, status } : i)),
    }));
  };

  const deleteIrrigation = (id: string) => {
    setState((prev) => ({
      ...prev,
      irrigations: prev.irrigations.filter((i) => i.id !== id),
    }));
  };

  const addExpense: OperationsContextValue['addExpense'] = (rec) => {
    setState((prev) => ({
      ...prev,
      expenses: [{ ...rec, id: newId('exp'), linkedActivityId: null }, ...prev.expenses],
    }));
  };

  const deleteExpense = (id: string) => {
    setState((prev) => ({
      ...prev,
      expenses: prev.expenses.filter((e) => e.id !== id),
      activities: prev.activities.map((a) => (a.linkedExpenseId === id ? { ...a, linkedExpenseId: null } : a)),
    }));
  };

  const addHarvest: OperationsContextValue['addHarvest'] = (rec) => {
    setState((prev) => ({
      ...prev,
      harvests: [{ ...rec, id: newId('har') }, ...prev.harvests],
    }));
  };

  const deleteHarvest = (id: string) => {
    setState((prev) => ({
      ...prev,
      harvests: prev.harvests.filter((h) => h.id !== id),
      sales: prev.sales.filter((s) => s.harvestId !== id),
    }));
  };

  const addSale: OperationsContextValue['addSale'] = (rec) => {
    const remaining = getRemainingHarvestKg(rec.harvestId);
    if (rec.quantitySoldKg <= 0) {
      return { ok: false, error: 'Sold quantity must be greater than zero.' };
    }
    if (rec.quantitySoldKg > remaining) {
      return {
        ok: false,
        error: `Cannot sell ${rec.quantitySoldKg} kg — only ${remaining} kg remaining from this harvest (prevents double-counting).`,
      };
    }
    const revenue = Number((rec.quantitySoldKg * rec.pricePerKg).toFixed(2));
    setState((prev) => ({
      ...prev,
      sales: [{ ...rec, id: newId('sal'), revenue }, ...prev.sales],
    }));
    return { ok: true };
  };

  const deleteSale = (id: string) => {
    setState((prev) => ({
      ...prev,
      sales: prev.sales.filter((s) => s.id !== id),
    }));
  };

  const value = useMemo<OperationsContextValue>(
    () => ({
      ...state,
      addActivity,
      deleteActivity,
      addIrrigation,
      updateIrrigationStatus,
      deleteIrrigation,
      addExpense,
      deleteExpense,
      addHarvest,
      deleteHarvest,
      addSale,
      deleteSale,
      getRemainingHarvestKg,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state]
  );

  return <OperationsContext.Provider value={value}>{children}</OperationsContext.Provider>;
}

export function useOperations() {
  const ctx = useContext(OperationsContext);
  if (!ctx) throw new Error('useOperations must be used inside OperationsProvider');
  return ctx;
}
