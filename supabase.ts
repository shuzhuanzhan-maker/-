import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? "";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? "";

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

// Safe placeholders let the static bundle build without local credentials. Every
// data operation checks isSupabaseConfigured before making a network request.
export const supabase = createClient(
  supabaseUrl || "https://not-configured.supabase.co",
  supabaseAnonKey || "not-configured",
  {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    },
  },
);

export function requireSupabaseConfig() {
  if (!isSupabaseConfigured) {
    throw new Error("尚未設定 Supabase 連線資訊。請設定 VITE_SUPABASE_URL 與 VITE_SUPABASE_ANON_KEY 後重新建置。");
  }
}
