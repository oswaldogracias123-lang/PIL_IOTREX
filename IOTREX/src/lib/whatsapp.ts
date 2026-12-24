import { useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/context/AuthContext';
import { useFarmContext } from '@/context/FarmContext';
import { useOperations } from '@/context/OperationsContext';
import { apiRequest } from '@/lib/apiClient';
import { buildFarmSnapshot } from '@/lib/farmAgents';
import { isLangCode } from '@/lib/languages';
import { fetchFarmWeather } from '@/services/weatherService';

export interface WhatsAppStatus {
  configured: boolean;
  /** Last four digits of the connected number. */
  phone_ending: string | null;
}

const STATUS_KEY = 'whatsapp-status';
/** Several changes in a row are sent together. */
const SYNC_DELAY_MS = 5_000;

export function useWhatsAppStatus(poll = false) {
  const { accessToken, user } = useAuth();
  return useQuery({
    queryKey: [STATUS_KEY, user?.id ?? 'local'],
    queryFn: () => apiRequest<WhatsAppStatus>('/whatsapp/status', { accessToken }),
    staleTime: 60_000,
    refetchInterval: poll ? 3_000 : false,
  });
}

export function useRefreshWhatsAppStatus() {
  const client = useQueryClient();
  return useCallback(() => client.invalidateQueries({ queryKey: [STATUS_KEY] }), [client]);
}

/** The same farm figures the voice assistant uses: no names, contact details or coordinates. */
export function useFarmDataForWhatsApp() {
  const { i18n } = useTranslation();
  const { activeFarm, currency } = useFarmContext();
  const { activities, irrigations, expenses, harvests, sales } = useOperations();
  const language = isLangCode(i18n.language) ? i18n.language : 'en';
  return useCallback(async () => {
    if (!activeFarm || activeFarm.sections.length === 0) return { language, farm: null };
    const [lng, lat] = activeFarm.centroid;
    const weather = await fetchFarmWeather(activeFarm.id, lat, lng).catch(() => null);
    return { language, farm: buildFarmSnapshot(activeFarm, { activities, irrigations, expenses, harvests, sales }, weather, currency) };
  }, [activeFarm, currency, language, activities, irrigations, expenses, harvests, sales]);
}

/** While the app is open, keeps the farm data behind a connected WhatsApp number up to date. */
export function WhatsAppSync() {
  const { accessToken } = useAuth();
  const { data } = useWhatsAppStatus();
  const collect = useFarmDataForWhatsApp();
  const linked = Boolean(data?.data?.phone_ending);
  useEffect(() => {
    if (!linked) return;
    let stopped = false;
    const timer = setTimeout(async () => {
      const body = JSON.stringify(await collect());
      if (!stopped) await apiRequest('/whatsapp/farm', { method: 'PUT', accessToken, body });
    }, SYNC_DELAY_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [linked, collect, accessToken]);
  return null;
}
