export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown[];
  };
  meta?: {
    request_id: string;
    timestamp: string;
  };
}

export const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/v1';
const REQUEST_TIMEOUT_MS = 20_000;

/** Never throws: network failures and non-JSON replies come back as { success: false }. */
export async function apiRequest<T>(
  path: string,
  options: RequestInit & { accessToken?: string } = {}
): Promise<ApiResponse<T>> {
  const { accessToken, headers, ...rest } = options;
  const reqHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(headers as Record<string, string> | undefined),
  };
  if (accessToken) {
    reqHeaders.Authorization = `Bearer ${accessToken}`;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}${path}`, { signal: controller.signal, ...rest, headers: reqHeaders });
    return (await res.json()) as ApiResponse<T>;
  } catch {
    return {
      success: false,
      error: { code: 'SERVER_UNREACHABLE', message: 'The IOTREX server could not be reached.' },
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchApiHealth() {
  return apiRequest<{
    service: string;
    version: string;
    status: string;
    integrations: Record<string, string>;
  }>('/health');
}
