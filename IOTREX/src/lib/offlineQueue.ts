import { apiRequest } from '@/lib/apiClient';
import { loadJson, newId, saveJson } from '@/lib/storage';

const OFFLINE_QUEUE_KEY = 'iofarms_offline_inspections_v1';

export interface OfflineInspectionItem {
  offline_client_id: string;
  farm_id: string;
  section_id?: string;
  inspected_at: string;
  notes: string;
  outcome:
    | 'problem_found'
    | 'no_problem_found'
    | 'unable_to_verify'
    | 'further_inspection'
    | 'expert_pending'
    | 'resolved';
}

const isQueue = (value: unknown): value is OfflineInspectionItem[] => Array.isArray(value);

export function getQueuedInspections(): OfflineInspectionItem[] {
  return loadJson(OFFLINE_QUEUE_KEY, isQueue, []);
}

/** Returns null when the inspection could not be stored on this device. */
export function enqueueOfflineInspection(
  item: Omit<OfflineInspectionItem, 'offline_client_id'>
): OfflineInspectionItem | null {
  const full: OfflineInspectionItem = { ...item, offline_client_id: newId('offline') };
  return saveJson(OFFLINE_QUEUE_KEY, [full, ...getQueuedInspections()]) ? full : null;
}

export async function flushOfflineInspections(accessToken: string): Promise<{ synced: number; failed: number }> {
  const batch = getQueuedInspections();
  let synced = 0;

  for (const { farm_id, ...body } of batch) {
    const res = await apiRequest(`/farms/${farm_id}/inspections`, {
      method: 'POST',
      accessToken,
      body: JSON.stringify(body),
    });
    if (!res.success) continue;
    synced += 1;
    // Re-read the queue: inspections may have been added while this request was running.
    saveJson(
      OFFLINE_QUEUE_KEY,
      getQueuedInspections().filter((queued) => queued.offline_client_id !== body.offline_client_id)
    );
  }
  return { synced, failed: batch.length - synced };
}
