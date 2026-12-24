import type { AreaState } from '@/types/iotrex';

/** What is left of a harvest, to the gram: 100.3 − 50.1 is 50.199999999999996 in floating point. */
export function unsoldKg(harvest: { id: string; quantityKg: number }, sales: Array<{ harvestId: string; quantitySoldKg: number }>): number {
  const sold = sales.filter((s) => s.harvestId === harvest.id).reduce((acc, s) => acc + s.quantitySoldKg, 0);
  return Math.max(0, Math.round((harvest.quantityKg - sold) * 1000) / 1000);
}

/** Amounts in different currencies cannot be added up, so totals only count the chosen one. */
export const inCurrency = <T extends { currency: string }>(records: T[], currency: string): T[] =>
  records.filter((r) => r.currency === currency);

/** The zone that grows this crop, or the whole farm when none or several do. */
export function zoneOfCrop(sections: Array<{ name: string; cropName: string }>, cropName: string): string {
  const crop = cropName.trim().toLowerCase();
  const growing = sections.filter((s) => s.cropName.trim().toLowerCase() === crop);
  return growing.length === 1 ? growing[0].name : 'Whole Farm';
}

/** The worst zone decides. A farm only counts as healthy when every zone has been assessed. */
export function overallAreaState(zones: Array<{ areaState: AreaState }>): AreaState {
  const has = (state: AreaState) => zones.some((z) => z.areaState === state);
  return (['RED', 'ORANGE', 'YELLOW', 'GREY'] as const).find(has) ?? (zones.length > 0 ? 'GREEN' : 'GREY');
}
