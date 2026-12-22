import { apiRequest } from '@/lib/apiClient';
import type { FarmSection, FarmSummary } from '@/types/iotrex';

export interface FarmSyncResult {
  /** Database id of the farm, present once the farm itself was created. */
  cloudId?: string;
  error?: string;
}

/** Copies a farm saved on this device, with its boundary and zones, to the user's account. */
export async function uploadFarm(
  farm: FarmSummary,
  sections: FarmSection[],
  accessToken: string
): Promise<FarmSyncResult> {
  const post = (path: string, method: string, body: unknown) =>
    apiRequest<{ id: string }>(path, { method, accessToken, body: JSON.stringify(body) });

  const created = await post('/farms', 'POST', {
    name: farm.name,
    description: farm.description,
    country: farm.country,
    state: farm.state,
    district: farm.district,
    farm_type: farm.farmType,
    ownership_info: farm.ownership,
  });
  const cloudId = created.data?.id;
  if (!created.success || !cloudId) return { error: created.error?.message ?? 'The farm could not be uploaded.' };

  const boundary = await post(`/farms/${cloudId}/boundary`, 'PUT', {
    geometry: farm.boundary,
    area_sqm: farm.areaSqm,
    perimeter_m: farm.boundaryVersions.at(-1)?.perimeterMeters ?? 0,
    change_reason: 'Confirmed registration boundary',
  });
  if (!boundary.success) return { cloudId, error: boundary.error?.message ?? 'The boundary could not be uploaded.' };

  for (const section of sections) {
    const res = await post(`/farms/${cloudId}/sections`, 'POST', {
      name: section.name,
      color_hex: section.colorHex,
      geometry: section.geometry,
      area_sqm: section.areaSqm,
    });
    if (!res.success) return { cloudId, error: res.error?.message ?? `${section.name} could not be uploaded.` };
  }
  return { cloudId };
}
