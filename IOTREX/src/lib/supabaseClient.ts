import type { SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';

export const isSupabaseFrontendConfigured = Boolean(supabaseUrl && supabaseAnonKey);

let client: Promise<SupabaseClient> | null = null;

/** Loads the Supabase library on first use, so it does not hold up the first page. Null when it is not set up. */
export async function getSupabase(): Promise<SupabaseClient | null> {
  if (!isSupabaseFrontendConfigured) return null;
  client ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  );
  try {
    return await client;
  } catch (err) {
    // The download failed: the next call tries again.
    client = null;
    throw err;
  }
}

/** Links in login emails carry the session in the address. It must be read before the router changes the address. */
export async function readLoginLink(): Promise<void> {
  if (!/[#?&](access_token|code|error_description)=/.test(window.location.hash + window.location.search)) return;
  const supabase = await getSupabase().catch(() => null);
  await supabase?.auth.getSession().catch(() => undefined);
}
