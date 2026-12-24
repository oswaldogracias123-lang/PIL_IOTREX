import { AI_WORKER_URL } from '@/lib/aiWorker';

export interface SoilParamEntry {
  code: string;
  label: string;
  value: string;
  unit: string;
  refRange: string;
  minRef: number;
  maxRef: number;
}

export const SOIL_PARAMS: SoilParamEntry[] = [
  { code: 'N', label: 'Nitrogen (N)', value: '', unit: 'kg/ha', refRange: '280 – 560 kg/ha', minRef: 280, maxRef: 560 },
  { code: 'P', label: 'Phosphorus (P)', value: '', unit: 'kg/ha', refRange: '11 – 25 kg/ha', minRef: 11, maxRef: 25 },
  { code: 'K', label: 'Potassium (K)', value: '', unit: 'kg/ha', refRange: '120 – 280 kg/ha', minRef: 120, maxRef: 280 },
  { code: 'pH', label: 'Soil pH', value: '', unit: 'pH', refRange: '6.0 – 7.5 pH', minRef: 6.0, maxRef: 7.5 },
  { code: 'EC', label: 'Electrical Conductivity (EC)', value: '', unit: 'dS/m', refRange: '0.0 – 1.0 dS/m', minRef: 0, maxRef: 1.0 },
  { code: 'OC', label: 'Organic Carbon (OC)', value: '', unit: '%', refRange: '0.50 – 0.75 %', minRef: 0.5, maxRef: 0.75 },
  { code: 'S', label: 'Sulphur (S)', value: '', unit: 'ppm', refRange: '10 – 20 ppm', minRef: 10, maxRef: 20 },
  { code: 'Zn', label: 'Zinc (Zn)', value: '', unit: 'ppm', refRange: '0.6 – 1.2 ppm', minRef: 0.6, maxRef: 1.2 },
  { code: 'Fe', label: 'Iron (Fe)', value: '', unit: 'ppm', refRange: '4.5 – 9.0 ppm', minRef: 4.5, maxRef: 9.0 },
  { code: 'B', label: 'Boron (B)', value: '', unit: 'ppm', refRange: '0.5 – 1.0 ppm', minRef: 0.5, maxRef: 1.0 },
  { code: 'Cu', label: 'Copper (Cu)', value: '', unit: 'ppm', refRange: '0.2 – 0.5 ppm', minRef: 0.2, maxRef: 0.5 },
  { code: 'Mn', label: 'Manganese (Mn)', value: '', unit: 'ppm', refRange: '2.0 – 4.0 ppm', minRef: 2.0, maxRef: 4.0 },
];

/** Names used by ai-workers/app/soil_ocr.py. */
const CODE_OF: Record<string, string> = {
  nitrogen: 'N', phosphorus: 'P', potassium: 'K', ph: 'pH', ec: 'EC', organic_carbon: 'OC',
  sulphur: 'S', zinc: 'Zn', iron: 'Fe', boron: 'B', copper: 'Cu', manganese: 'Mn',
};
/** Different names for the same amount, so the number does not change. */
const SAME_UNIT: Record<string, string> = { 'mg/kg': 'ppm', 'ms/cm': 'dS/m', 'ds/m': 'dS/m' };

export interface ReadParameter {
  parameter_key: string;
  value: number;
  original_unit: string;
}

/** Puts the values of a report into the form. Fields the report does not have stay empty. */
export function fillSoilParams(read: ReadParameter[]): SoilParamEntry[] {
  return SOIL_PARAMS.map((param) => {
    const found = read.find((r) => CODE_OF[r.parameter_key] === param.code);
    if (!found) return param;
    const unit = SAME_UNIT[found.original_unit.toLowerCase()] ?? found.original_unit;
    return { ...param, value: String(found.value), unit: unit.toLowerCase() === param.unit.toLowerCase() ? param.unit : unit };
  });
}

/** Null when the report uses another unit than the reference range, because the two cannot be compared. */
export function isInRange(param: SoilParamEntry): boolean | null {
  const usual = SOIL_PARAMS.find((p) => p.code === param.code)?.unit;
  const value = Number(param.value);
  if (usual !== param.unit || !Number.isFinite(value)) return null;
  return value >= param.minRef && value <= param.maxRef;
}

export type SoilReading = { params: SoilParamEntry[]; count: number } | { problem: 'unreadable' | 'offline' };

export async function readSoilReport(file: File, signal: AbortSignal): Promise<SoilReading> {
  const form = new FormData();
  form.append('file', file);
  try {
    const res = await fetch(`${AI_WORKER_URL}/soil/extract`, { method: 'POST', body: form, signal });
    if (res.status === 400 || res.status === 413 || res.status === 422) return { problem: 'unreadable' };
    if (!res.ok) return { problem: 'offline' };
    const { parameters } = (await res.json()) as { parameters: ReadParameter[] };
    const params = fillSoilParams(parameters);
    return { params, count: params.filter((p) => p.value !== '').length };
  } catch {
    return { problem: 'offline' };
  }
}
