import { supabase, requireSupabaseConfig } from "@/lib/supabase";
import type { BookCondition } from "@shared/points";

export type BookStatus = "available" | "hidden" | "redeemed";
export type Book = {
  id: string;
  isbn: string;
  title: string;
  author: string;
  coverUrl: string | null;
  category: string;
  condition: BookCondition;
  points: number;
  area: string;
  status?: BookStatus;
  createdAt?: string;
};
export type BookCategory = { name: string; active: boolean; sortOrder: number };

export type LedgerEntry = {
  id: string;
  userId: string;
  actorUserId: string | null;
  entryType: "intake" | "redemption" | "adjustment";
  delta: number;
  balanceAfter: number;
  reason: string;
  createdAt: string;
  actorName: string | null;
  actorEmail: string | null;
  memberName?: string | null;
  memberEmail?: string | null;
};

export type MyPoints = { balance: number; entries: LedgerEntry[] };
export type AdminAccess = {
  isSuperAdmin: boolean;
  canManageBooks: boolean;
  canManagePoints: boolean;
  canViewAllRecords: boolean;
};
export type MemberAccount = {
  id: string;
  name: string | null;
  email: string | null;
  balance: number;
};
export type AdminMember = MemberAccount & AdminAccess;
export type AdminRecordsPage = { page: number; hasMore: boolean; entries: LedgerEntry[] };

function raise(error: { code?: string; message: string } | null): never | void {
  if (!error) return;
  const message = error.message || "Supabase 請求失敗。";
  if (error.code === "23505" || /books_isbn_normalized_uidx|duplicate key/i.test(message)) {
    throw new Error("這個 ISBN 已登記過收書，不可重複存點。");
  }
  if (/insufficient|餘額|點數不足/i.test(message)) {
    throw new Error(message.includes("點數") || message.includes("餘額") ? message : "點數不足，無法完成交易。");
  }
  if (error.code === "42501" || /permission|required|row-level security/i.test(message)) {
    throw new Error("目前帳號沒有執行此操作的管理權限，或尚未完成登入。");
  }
  throw new Error(message);
}

function requireData<T>(data: T | null, error: { code?: string; message: string } | null): T {
  raise(error);
  if (data === null) throw new Error("Supabase 沒有回傳資料。");
  return data;
}

function asArray<T>(data: unknown): T[] {
  return Array.isArray(data) ? data as T[] : [];
}

function mapBook(row: Record<string, unknown>): Book {
  return {
    id: String(row.id),
    isbn: String(row.isbn ?? ""),
    title: String(row.title ?? ""),
    author: String(row.author ?? ""),
    coverUrl: typeof row.cover_url === "string" ? row.cover_url : null,
    category: String(row.category ?? ""),
    condition: row.condition as BookCondition,
    points: Number(row.points ?? 0),
    area: String(row.area ?? "校園／圖書館服務點"),
    ...(typeof row.status === "string" ? { status: row.status as BookStatus } : {}),
    ...(typeof row.created_at === "string" ? { createdAt: row.created_at } : {}),
  };
}

export async function listCatalog(): Promise<Book[]> {
  requireSupabaseConfig();
  const { data, error } = await supabase
    .from("public_available_books")
    .select("id,isbn,title,author,cover_url,category,condition,points,area,created_at")
    .order("created_at", { ascending: false });
  raise(error);
  return (data ?? []).map((row) => mapBook(row as Record<string, unknown>));
}

export async function listBookCategories(): Promise<string[]> {
  requireSupabaseConfig();
  const { data, error } = await supabase
    .from("public_book_categories")
    .select("name")
    .order("sort_order", { ascending: true });
  raise(error);
  return (data ?? []).map((row) => String(row.name));
}

export async function listManagedBookCategories(): Promise<BookCategory[]> {
  requireSupabaseConfig();
  const { data, error } = await supabase.rpc("rpc_admin_list_book_categories");
  raise(error);
  return asArray<BookCategory>(data);
}

export async function saveBookCategory(input: { name: string; oldName?: string }): Promise<void> {
  requireSupabaseConfig();
  const { error } = await supabase.rpc("rpc_admin_save_book_category", {
    p_name: input.name,
    p_old_name: input.oldName ?? null,
  });
  raise(error);
}

export async function setBookCategoryActive(input: { name: string; active: boolean }): Promise<void> {
  requireSupabaseConfig();
  const { error } = await supabase.rpc("rpc_admin_set_book_category_active", {
    p_name: input.name,
    p_active: input.active,
  });
  raise(error);
}

export async function getMyPoints(): Promise<MyPoints> {
  requireSupabaseConfig();
  const { data, error } = await supabase.rpc("rpc_my_points");
  return requireData(data as MyPoints | null, error);
}

export async function getAdminAccess(): Promise<AdminAccess> {
  requireSupabaseConfig();
  const { data, error } = await supabase.rpc("rpc_admin_access");
  return requireData(data as AdminAccess | null, error);
}

export async function redeemBook(bookId: string): Promise<{ bookId: string; title: string; delta: number; balance: number }> {
  requireSupabaseConfig();
  const { data, error } = await supabase.rpc("rpc_redeem_book", { p_book_id: bookId });
  return requireData(data as { bookId: string; title: string; delta: number; balance: number } | null, error);
}

export async function listAdminMembers(): Promise<AdminMember[]> {
  requireSupabaseConfig();
  const { data, error } = await supabase.rpc("rpc_admin_list_members");
  raise(error);
  return asArray<AdminMember>(data);
}

export async function listPointAccounts(): Promise<MemberAccount[]> {
  requireSupabaseConfig();
  const { data, error } = await supabase.rpc("rpc_admin_point_accounts");
  raise(error);
  return asArray<MemberAccount>(data);
}

export async function listPointLedger(userId: string): Promise<LedgerEntry[]> {
  requireSupabaseConfig();
  const { data, error } = await supabase.rpc("rpc_admin_point_ledger", { p_user_id: userId });
  raise(error);
  return asArray<LedgerEntry>(data);
}

export async function listAllRecords(page: number): Promise<AdminRecordsPage> {
  requireSupabaseConfig();
  const { data, error } = await supabase.rpc("rpc_admin_records", { p_page: page });
  return requireData(data as AdminRecordsPage | null, error);
}

export async function setMemberPermissions(input: {
  userId: string;
  canManageBooks: boolean;
  canManagePoints: boolean;
  canViewAllRecords: boolean;
}): Promise<void> {
  requireSupabaseConfig();
  const { error } = await supabase.rpc("rpc_admin_set_permissions", {
    p_user_id: input.userId,
    p_can_manage_books: input.canManageBooks,
    p_can_manage_points: input.canManagePoints,
    p_can_view_all_records: input.canViewAllRecords,
  });
  raise(error);
}

export async function adjustMemberPoints(input: {
  userId: string;
  delta: number;
  reason: string;
}): Promise<{ userId: string; delta: number; balance: number }> {
  requireSupabaseConfig();
  const { data, error } = await supabase.rpc("rpc_adjust_points", {
    p_user_id: input.userId,
    p_delta: input.delta,
    p_reason: input.reason,
  });
  return requireData(data as { userId: string; delta: number; balance: number } | null, error);
}

export async function listManagedBooks(): Promise<Book[]> {
  requireSupabaseConfig();
  const { data, error } = await supabase
    .from("books")
    .select("id,isbn,title,author,cover_url,category,condition,points,area,status,created_at")
    .order("created_at", { ascending: false });
  raise(error);
  return (data ?? []).map((row) => mapBook(row as Record<string, unknown>));
}

export async function updateManagedBook(input: {
  bookId: string;
  title: string;
  author: string;
  category: string;
  condition: BookCondition;
}): Promise<{ bookId: string; points: number }> {
  requireSupabaseConfig();
  const { data, error } = await supabase.rpc("rpc_admin_update_book", {
    p_book_id: input.bookId,
    p_title: input.title,
    p_author: input.author,
    p_category: input.category,
    p_condition: input.condition,
  });
  return requireData(data as { bookId: string; points: number } | null, error);
}

export async function setManagedBookListing(input: { bookId: string; listed: boolean }): Promise<BookStatus> {
  requireSupabaseConfig();
  const status: BookStatus = input.listed ? "available" : "hidden";
  const { error } = await supabase.rpc("rpc_admin_set_book_status", { p_book_id: input.bookId, p_status: status });
  raise(error);
  return status;
}

export async function uploadBookCover(file: File): Promise<{ coverUrl: string; path: string }> {
  requireSupabaseConfig();
  if (file.size > 400 * 1024) throw new Error("封面圖片壓縮後仍超過 400 KB，請重新選擇或拍攝。");
  if (!new Set(["image/jpeg", "image/png", "image/webp"]).has(file.type)) {
    throw new Error("Storage 僅接受 JPEG、PNG 或 WebP 圖片。");
  }
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  raise(userError);
  if (!user) throw new Error("請先登入管理員帳號。");
  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from("book-covers").upload(path, file, {
    cacheControl: "31536000",
    contentType: file.type,
    upsert: false,
  });
  raise(error);
  const { data: publicUrl } = supabase.storage.from("book-covers").getPublicUrl(path);
  return { coverUrl: publicUrl.publicUrl, path };
}

export async function intakeBook(input: {
  memberId: string;
  isbn: string;
  title: string;
  author: string;
  category: string;
  condition: BookCondition;
  coverUrl: string | null;
}): Promise<{ bookId: string; isbn: string; points: number; balance: number }> {
  requireSupabaseConfig();
  const { data, error } = await supabase.rpc("rpc_intake_book", {
    p_isbn: input.isbn,
    p_title: input.title,
    p_author: input.author,
    p_cover_url: input.coverUrl,
    p_category: input.category,
    p_condition: input.condition,
    p_owner_id: input.memberId,
    p_reason: null,
  });
  return requireData(data as { bookId: string; isbn: string; points: number; balance: number } | null, error);
}
