import type { ReactNode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FarmProvider, useFarmContext } from '@/context/FarmContext';
import { OperationsProvider, useOperations } from '@/context/OperationsContext';
import { onNotice } from '@/lib/notice';
import type { LngLatTuple } from '@/types/iotrex';

const FARMS_KEY = 'iofarms_twin_store_v2';
const square: LngLatTuple[] = [[73.8, 20], [73.802, 20], [73.802, 20.002], [73.8, 20.002]];
const farmInput = {
  name: 'Test farm', description: '', country: 'India', state: 'MH', district: 'Pune', farmType: '', ownership: '',
  boundaryPoints: square,
};
const farmWrapper = ({ children }: { children: ReactNode }) => <FarmProvider>{children}</FarmProvider>;
const opsWrapper = ({ children }: { children: ReactNode }) => <OperationsProvider>{children}</OperationsProvider>;

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('farm store', () => {
  it('keeps farms and preferences after a reload', () => {
    const first = renderHook(useFarmContext, { wrapper: farmWrapper });
    act(() => {
      first.result.current.createFarm(farmInput);
      first.result.current.setAreaUnit('hectares');
      first.result.current.setSensorMode('B_CONNECTED');
    });
    first.unmount();
    const second = renderHook(useFarmContext, { wrapper: farmWrapper });
    expect(second.result.current.activeFarm?.name).toBe('Test farm');
    expect(second.result.current.areaUnit).toBe('hectares');
    expect(second.result.current.sensorMode).toBe('B_CONNECTED');
  });

  it('never makes an archived farm the active one', () => {
    const { result } = renderHook(useFarmContext, { wrapper: farmWrapper });
    let id = '';
    act(() => {
      id = result.current.createFarm(farmInput).id;
    });
    act(() => result.current.archiveFarm(id));
    expect(result.current.activeFarm).toBeNull();
  });

  it('rejects a boundary that crosses itself', () => {
    const { result } = renderHook(useFarmContext, { wrapper: farmWrapper });
    const bowTie: LngLatTuple[] = [square[0], square[2], square[1], square[3]];
    expect(() => result.current.createFarm({ ...farmInput, boundaryPoints: bowTie })).toThrow(/self-intersect/);
  });

  it('backs up unreadable data instead of overwriting it', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.setItem(FARMS_KEY, '[{"id":"broken"');
    renderHook(useFarmContext, { wrapper: farmWrapper });
    expect(localStorage.getItem(`${FARMS_KEY}_backup`)).toBe('[{"id":"broken"');
  });

  it('tells the user when storage is full', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = renderHook(useFarmContext, { wrapper: farmWrapper });
    const notices: string[] = [];
    const stop = onNotice((n) => notices.push(n.text));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    act(() => {
      result.current.createFarm(farmInput);
    });
    stop();
    expect(notices.join()).toMatch(/could not be saved/);
  });
});

describe('operations store', () => {
  it('keeps the expense but drops its link when the activity is deleted', () => {
    const { result } = renderHook(useOperations, { wrapper: opsWrapper });
    act(() =>
      result.current.addActivity(
        {
          farmId: 'f', sectionId: 's', sectionName: 'Zone 1', type: 'Sowing', date: '2026-06-01', quantity: '1',
          unit: 'kg', cost: 500, notes: '', recordedBy: 'x',
        },
        'USD'
      )
    );
    expect(result.current.expenses[0]).toMatchObject({ amount: 500, currency: 'USD' });
    act(() => result.current.deleteActivity(result.current.activities[0].id));
    expect(result.current.expenses).toHaveLength(1);
    expect(result.current.expenses[0].linkedActivityId).toBeNull();
  });

  it('loads older saved data that lacks newer lists', () => {
    localStorage.setItem('iofarms_operations_store_v2', JSON.stringify({ activities: [], expenses: [] }));
    const { result } = renderHook(useOperations, { wrapper: opsWrapper });
    expect(result.current.sales).toEqual([]);
  });
});
