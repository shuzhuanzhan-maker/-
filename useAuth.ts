import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { startLogin } from "@/const";
import { requireSupabaseConfig, supabase } from "@/lib/supabase";

type AppUser = { id: string; email: string | null; name: string | null };
type UseAuthOptions = { redirectOnUnauthenticated?: boolean; redirectPath?: string };

function toAppUser(user: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null): AppUser | null {
  if (!user) return null;
  const metadata = user.user_metadata ?? {};
  const displayName = metadata.full_name ?? metadata.name ?? metadata.display_name;
  return { id: user.id, email: user.email ?? null, name: typeof displayName === "string" ? displayName : null };
}

export function useAuth(options?: UseAuthOptions) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let active = true;
    let currentUserId: string | null | undefined;
    try {
      requireSupabaseConfig();
      void supabase.auth.getSession().then(({ data, error: sessionError }) => {
        if (!active) return;
        if (sessionError) setError(sessionError);
        const nextUser = toAppUser(data.session?.user ?? null);
        currentUserId = nextUser?.id ?? null;
        setUser(nextUser);
        setLoading(false);
      }).catch((reason: unknown) => {
        if (!active) return;
        setError(reason instanceof Error ? reason : new Error(String(reason)));
        setLoading(false);
      });
      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        const nextUser = toAppUser(session?.user ?? null);
        const nextUserId = nextUser?.id ?? null;
        if (currentUserId !== undefined && currentUserId !== nextUserId) queryClient.clear();
        currentUserId = nextUserId;
        setUser(nextUser);
        setLoading(false);
        setError(null);
      });
      return () => { active = false; subscription.unsubscribe(); };
    } catch (reason) {
      setError(reason instanceof Error ? reason : new Error(String(reason)));
      setLoading(false);
      return () => { active = false; };
    }
  }, [queryClient]);

  const logout = useCallback(async () => {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) throw signOutError;
    setUser(null);
    await queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    if (loading || user || !options?.redirectOnUnauthenticated) return;
    if (options.redirectPath && window.location.pathname === options.redirectPath) return;
    void startLogin();
  }, [loading, user, options?.redirectOnUnauthenticated, options?.redirectPath]);

  return { user, loading, error, isAuthenticated: Boolean(user), refresh: async () => {
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    const nextUser = toAppUser(data.session?.user ?? null);
    setUser(nextUser);
    return nextUser;
  }, logout };
}
