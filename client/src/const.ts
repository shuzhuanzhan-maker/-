import { requireSupabaseConfig, supabase } from "@/lib/supabase";

/** Send a Supabase passwordless magic link; no service key is ever exposed in the browser. */
export async function startLogin() {
  const email = window.prompt("請輸入電子郵件，書轉站會寄送一次性登入連結：")?.trim();
  if (!email) return;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    window.alert("請輸入有效的電子郵件地址。");
    return;
  }
  try {
    requireSupabaseConfig();
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${window.location.origin}/` } });
    if (error) throw error;
    window.alert("登入連結已寄出，請查看信箱並在同一瀏覽器完成登入。若未收到，請檢查垃圾郵件或 Supabase Auth Email 設定。");
  } catch (error) {
    window.alert(error instanceof Error ? error.message : "無法寄送登入連結，請稍後重試。");
  }
}
