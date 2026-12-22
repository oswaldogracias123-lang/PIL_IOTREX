/** Defaults to the same-origin proxy in vite.config.ts, so phones on the local network work too. */
export const AI_WORKER_URL = (
  (import.meta.env.VITE_AI_WORKER_URL as string | undefined) || '/ai-workers'
).replace(/\/$/, '');
