import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FarmProvider } from '@/context/FarmContext';
import { OperationsProvider, useOperations } from '@/context/OperationsContext';
import { inCurrency, overallAreaState, unsoldKg, zoneOfCrop } from '@/lib/records';
import { fillSoilParams, isInRange, readSoilReport } from '@/lib/soilReader';
import { ReportsHistoryPage } from '@/pages/ReportsHistoryPage';
import { SoilIntelligencePage } from '@/pages/SoilIntelligencePage';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('selling a harvest', () => {
  const wrapper = ({ children }: { children: ReactNode }) => <OperationsProvider>{children}</OperationsProvider>;

  it('can sell exactly what is left, also with decimals', () => {
    const { result } = renderHook(useOperations, { wrapper });
    act(() => result.current.addHarvest({ farmId: 'f', sectionName: 'Zone 1', cropName: 'Onion', harvestDate: '2026-12-01', quantityKg: 100.3, areaAcres: 1, grade: 'Grade A', notes: '' }));
    const harvestId = result.current.harvests[0].id;
    const sell = (quantitySoldKg: number) => {
      let answer = { ok: false };
      act(() => {
        answer = result.current.addSale({ farmId: 'f', harvestId, cropName: 'Onion', buyer: 'B', market: 'M', quantitySoldKg, pricePerKg: 28.5, currency: 'INR', saleDate: '2026-12-02', paymentStatus: 'Paid', notes: '' });
      });
      return answer.ok;
    };
    expect(sell(50.1)).toBe(true);
    expect(result.current.getRemainingHarvestKg(harvestId)).toBe(50.2);
    expect(sell(50.3)).toBe(false);
    expect(sell(50.2)).toBe(true);
    expect(result.current.getRemainingHarvestKg(harvestId)).toBe(0);
    expect(result.current.sales[0].revenue).toBe(1430.7);
  });

  it('leaves nothing over from rounding', () => {
    expect(unsoldKg({ id: 'h', quantityKg: 0.3 }, [{ harvestId: 'h', quantitySoldKg: 0.1 }, { harvestId: 'h', quantitySoldKg: 0.2 }])).toBe(0);
  });
});

describe('records', () => {
  it('never adds up two currencies', () => {
    expect(inCurrency([{ currency: 'INR', amount: 1 }, { currency: 'USD', amount: 2 }], 'USD')).toEqual([{ currency: 'USD', amount: 2 }]);
  });
  it('books a harvest on the zone that grows the crop', () => {
    const zones = [{ name: 'North', cropName: 'Tomato' }, { name: 'East', cropName: 'Grapes' }, { name: 'West', cropName: 'Onion' }, { name: 'South', cropName: 'Onion' }];
    expect(zoneOfCrop(zones, ' grapes ')).toBe('East');
    expect(zoneOfCrop(zones, 'Onion')).toBe('Whole Farm');
    expect(zoneOfCrop(zones, 'Wheat')).toBe('Whole Farm');
  });
  it('does not call a farm healthy before it was assessed', () => {
    expect(overallAreaState([])).toBe('GREY');
    expect(overallAreaState([{ areaState: 'GREEN' }, { areaState: 'GREY' }])).toBe('GREY');
    expect(overallAreaState([{ areaState: 'GREEN' }])).toBe('GREEN');
    expect(overallAreaState([{ areaState: 'GREY' }, { areaState: 'ORANGE' }, { areaState: 'RED' }])).toBe('RED');
  });
});

describe('reading a soil report', () => {
  const read = [
    { parameter_key: 'ph', value: 7.9, original_unit: 'pH' },
    { parameter_key: 'zinc', value: 0.7, original_unit: 'mg/kg' },
    { parameter_key: 'nitrogen', value: 300, original_unit: 'ppm' },
  ];

  it('fills in the values, keeps the unit of the lab and judges only what can be compared', () => {
    const params = Object.fromEntries(fillSoilParams(read).map((p) => [p.code, p]));
    expect(params.pH).toMatchObject({ value: '7.9', unit: 'pH' });
    expect(isInRange(params.pH)).toBe(false);
    expect(params.Zn).toMatchObject({ value: '0.7', unit: 'ppm' });
    expect(isInRange(params.Zn)).toBe(true);
    expect(params.N).toMatchObject({ value: '300', unit: 'ppm' });
    expect(isInRange(params.N)).toBeNull();
    expect(params.K.value).toBe('');
  });

  it('tells a bad file from a reader that is down', async () => {
    const file = new File(['x'], 'r.pdf', { type: 'application/pdf' });
    const signal = new AbortController().signal;
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 422 })));
    expect(await readSoilReport(file, signal)).toEqual({ problem: 'unreadable' });
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('down'))));
    expect(await readSoilReport(file, signal)).toEqual({ problem: 'offline' });
  });

  it('shows the values in the form after choosing a file', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ parameters: read })));
    const { container } = render(<FarmProvider><MemoryRouter><SoilIntelligencePage /></MemoryRouter></FarmProvider>);
    const input = container.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(['x'], 'r.pdf', { type: 'application/pdf' })] } });
    await waitFor(() => expect(screen.getByText(/Values read from the file: 3 of 12/)).toBeTruthy());
    expect((screen.getByPlaceholderText('pH') as HTMLInputElement).value).toBe('7.9');
  });
});

describe('report tabs', () => {
  it('opens the tab named in the address', () => {
    render(
      <FarmProvider><OperationsProvider><MemoryRouter initialEntries={['/reports?tab=history']}><ReportsHistoryPage /></MemoryRouter></OperationsProvider></FarmProvider>
    );
    expect(screen.getByRole('heading', { name: 'Farm History' })).toBeTruthy();
  });
});
