import React, { createContext, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabase, isSupabaseFrontendConfigured } from '@/lib/supabaseClient';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  accessToken: string | undefined;
  loading: boolean;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string, fullName?: string) => Promise<{ error: string | null; needsConfirmation?: boolean }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseFrontendConfigured);

  useEffect(() => {
    let mounted = true;
    let unsubscribe = () => undefined as void;
    void (async () => {
      try {
        const supabase = await getSupabase();
        if (!mounted || !supabase) return;
        const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
          setSession(nextSession);
          setUser(nextSession?.user ?? null);
          setLoading(false);
        });
        unsubscribe = () => listener.subscription.unsubscribe();
        const { data } = await supabase.auth.getSession();
        if (!mounted) return;
        setSession(data.session);
        setUser(data.session?.user ?? null);
      } catch (err) {
        console.error('Could not restore the session', err);
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    const supabase = await getSupabase().catch(() => undefined);
    if (supabase === undefined) return { error: 'The login service could not be reached. Check your internet and try again.' };
    if (!supabase) return { error: 'Supabase Auth is not configured in .env.' };
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error ? error.message : null };
  };

  const signUp = async (email: string, password: string, fullName?: string) => {
    const supabase = await getSupabase().catch(() => undefined);
    if (supabase === undefined) return { error: 'The login service could not be reached. Check your internet and try again.' };
    if (!supabase) return { error: 'Supabase Auth is not configured in .env.' };
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: fullName ? { data: { full_name: fullName } } : undefined,
    });
    if (error) return { error: error.message };
    return { error: null, needsConfirmation: !data.session };
  };

  const signOut = async () => {
    const supabase = await getSupabase();
    await supabase?.auth.signOut();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        accessToken: session?.access_token,
        loading,
        isConfigured: isSupabaseFrontendConfigured,
        signIn,
        signUp,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
