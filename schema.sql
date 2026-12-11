-- 書轉站：Supabase PostgreSQL schema / policies / RPC
-- 請在全新或已清理舊政策的 Supabase 專案 SQL Editor 以管理權限執行。
-- 瀏覽器只使用 VITE_SUPABASE_URL + anon/publishable key；絕不可使用 service_role key。
-- 表格禁止前端直接寫入；所有異動由下方檢查 auth.uid() 與管理權限的 RPC 執行。

begin;

create extension if not exists pgcrypto;

grant usage on schema public to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 會員、權限、書籍與不可變點數帳本
-- -----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  email text,
  display_name text,
  created_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.point_accounts (
  user_id uuid primary key references public.profiles(id) on delete restrict,
  balance integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.admin_permissions (
  user_id uuid not null references public.profiles(id) on delete restrict,
  -- books：管理書籍；points：點數調整及服務點收書；all_records：只檢視全站收換書紀錄。
  permission text not null check (permission in ('books', 'points', 'all_records')),
  granted_at timestamptz not null default pg_catalog.now(),
  granted_by uuid references public.profiles(id) on delete set null,
  primary key (user_id, permission)
);

create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  isbn text not null check (pg_catalog.length(pg_catalog.btrim(isbn)) > 0),
  title text not null check (pg_catalog.length(pg_catalog.btrim(title)) between 1 and 160),
  author text not null default '',
  cover_url text,
  category text not null check (pg_catalog.length(pg_catalog.btrim(category)) between 1 and 80),
  condition text not null check (condition in ('輕微閱讀痕跡', '保存良好', '近全新')),
  points integer not null check (points in (5, 10, 15)),
  area text not null default '校園／圖書館服務點',
  owner_id uuid not null references public.profiles(id) on delete restrict,
  intake_operator_id uuid references public.profiles(id) on delete set null,
  status text not null default 'available' check (status in ('available', 'hidden', 'redeemed')),
  redeemer_id uuid references public.profiles(id) on delete set null,
  redeemed_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  check ((status = 'redeemed') = (redeemer_id is not null)),
  check ((status = 'redeemed') = (redeemed_at is not null))
);

create table if not exists public.book_categories (
  category_name text primary key check (pg_catalog.length(pg_catalog.btrim(category_name)) between 1 and 80),
  is_active boolean not null default true,
  sort_order integer not null,
  created_at timestamptz not null default pg_catalog.now()
);
create unique index if not exists book_categories_case_insensitive_uidx
  on public.book_categories (pg_catalog.lower(category_name));
create index if not exists book_categories_active_sort_idx
  on public.book_categories (sort_order, category_name) where is_active;

insert into public.book_categories (category_name, sort_order)
values ('文學小說', 10), ('心理成長', 20), ('生活風格', 30), ('自然科普', 40), ('親子童書', 50)
on conflict (category_name) do nothing;

-- Preserve custom categories already referenced by books when applying this schema to an existing database.
insert into public.book_categories (category_name, is_active, sort_order)
select legacy.category_name, true,
       50 + (pg_catalog.row_number() over (order by legacy.category_name)::integer * 10)
from (
  select distinct pg_catalog.btrim(b.category) as category_name
  from public.books as b
  where pg_catalog.length(pg_catalog.btrim(b.category)) between 1 and 80
    and not exists (
      select 1 from public.book_categories as c
      where pg_catalog.lower(c.category_name) = pg_catalog.lower(pg_catalog.btrim(b.category))
    )
) as legacy
on conflict (category_name) do nothing;

-- ISBN-10 由前端先正規化為含正確檢查碼的 ISBN-13；索引同時阻擋格式化重複值。
create unique index if not exists books_isbn_normalized_uidx
  on public.books (pg_catalog.upper(pg_catalog.regexp_replace(pg_catalog.btrim(isbn), '[-[:space:]]', '', 'g')));
create index if not exists books_available_created_idx
  on public.books (created_at desc) where status = 'available';
create index if not exists books_owner_idx on public.books (owner_id);

create table if not exists public.point_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.point_accounts(user_id) on delete restrict,
  actor_user_id uuid references public.profiles(id) on delete set null,
  entry_type text not null check (entry_type in ('intake', 'redemption', 'adjustment')),
  delta integer not null check (delta <> 0),
  balance_after integer not null check (balance_after >= 0),
  reason text not null check (pg_catalog.length(pg_catalog.btrim(reason)) between 1 and 500),
  book_id uuid references public.books(id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  check (
    (entry_type = 'intake' and delta > 0) or
    (entry_type = 'redemption' and delta < 0) or
    entry_type = 'adjustment'
  )
);
create index if not exists point_ledger_user_created_idx
  on public.point_ledger (user_id, created_at desc, id desc);
create index if not exists point_ledger_type_created_idx
  on public.point_ledger (entry_type, created_at desc, id desc);

-- -----------------------------------------------------------------------------
-- Supabase Auth trigger: every Auth user gets a profile and zero-point account.
-- -----------------------------------------------------------------------------

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(
      nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'name'), ''),
      nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'display_name'), '')
    )
  )
  on conflict (id) do update
    set email = excluded.email,
        display_name = coalesce(excluded.display_name, public.profiles.display_name);

  insert into public.point_accounts (user_id, balance)
  values (new.id, 0)
  on conflict (user_id) do nothing;
  return new;
end;
$function$;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created_bookloop on auth.users;
create trigger on_auth_user_created_bookloop
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create or replace function public.sync_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(
      nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'name'), ''),
      nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'display_name'), '')
    )
  )
  on conflict (id) do update
    set email = excluded.email,
        display_name = coalesce(excluded.display_name, public.profiles.display_name);
  insert into public.point_accounts (user_id, balance)
  values (new.id, 0)
  on conflict (user_id) do nothing;
  return new;
end;
$function$;
revoke all on function public.sync_auth_user_profile() from public, anon, authenticated;
drop trigger if exists on_auth_user_profile_changed_bookloop on auth.users;
create trigger on_auth_user_profile_changed_bookloop
after update of email, raw_user_meta_data on auth.users
for each row execute function public.sync_auth_user_profile();

-- Backfill Auth accounts that existed before this migration.
insert into public.profiles (id, email, display_name)
select u.id, u.email,
       coalesce(nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), ''),
                nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), ''),
                nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'display_name'), ''))
from auth.users as u
on conflict (id) do update set email = excluded.email,
  display_name = coalesce(excluded.display_name, public.profiles.display_name);
insert into public.point_accounts (user_id, balance)
select p.id, 0 from public.profiles as p
on conflict (user_id) do nothing;

-- -----------------------------------------------------------------------------
-- Role helpers. all_records is intentionally NOT a wildcard or superadmin role.
-- Highest administrator is the verified Supabase Auth identity using this email.
-- -----------------------------------------------------------------------------

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select auth.uid() is not null and exists (
    select 1 from auth.users as u
    where u.id = auth.uid()
      and pg_catalog.lower(u.email) = 'shuzhuanzhan@gmail.com'
      and u.email_confirmed_at is not null
  );
$function$;

create or replace function public.has_admin_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select auth.uid() is not null and (
    public.is_super_admin() or exists (
      select 1 from public.admin_permissions as ap
      where ap.user_id = auth.uid() and ap.permission = p_permission
    )
  );
$function$;
revoke all on function public.is_super_admin() from public, anon;
revoke all on function public.has_admin_permission(text) from public, anon;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.has_admin_permission(text) to authenticated;

-- -----------------------------------------------------------------------------
-- Book/account timestamps and append-only ledger guard.
-- -----------------------------------------------------------------------------

create or replace function public.touch_book_updated_at()
returns trigger language plpgsql set search_path = pg_catalog, public
as $function$ begin new.updated_at := pg_catalog.now(); return new; end; $function$;
revoke all on function public.touch_book_updated_at() from public, anon, authenticated;
drop trigger if exists books_touch_updated_at on public.books;
create trigger books_touch_updated_at before update on public.books
for each row execute function public.touch_book_updated_at();

create or replace function public.touch_point_account_updated_at()
returns trigger language plpgsql set search_path = pg_catalog, public
as $function$ begin new.updated_at := pg_catalog.now(); return new; end; $function$;
revoke all on function public.touch_point_account_updated_at() from public, anon, authenticated;
drop trigger if exists point_accounts_touch_updated_at on public.point_accounts;
create trigger point_accounts_touch_updated_at before update on public.point_accounts
for each row execute function public.touch_point_account_updated_at();

create or replace function public.reject_point_ledger_mutation()
returns trigger language plpgsql set search_path = pg_catalog, public
as $function$
begin
  raise exception 'point_ledger is append-only; UPDATE and DELETE are forbidden' using errcode = '55000';
end;
$function$;
revoke all on function public.reject_point_ledger_mutation() from public, anon, authenticated;
drop trigger if exists point_ledger_immutable on public.point_ledger;
create trigger point_ledger_immutable before update or delete on public.point_ledger
for each row execute function public.reject_point_ledger_mutation();

-- RPC accepts canonical ISBN-13 only; ISBN-10 conversion/check-digit validation stays in shared/points.ts.
create or replace function public.is_valid_isbn13(p_isbn text)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog, public
as $function$
declare
  v_sum integer := 0;
  v_index integer;
begin
  if p_isbn is null or p_isbn !~ '^[0-9]{13}$' then return false; end if;
  for v_index in 1..12 loop
    v_sum := v_sum + pg_catalog.substring(p_isbn from v_index for 1)::integer
      * case when v_index % 2 = 1 then 1 else 3 end;
  end loop;
  return ((10 - (v_sum % 10)) % 10) = pg_catalog.substring(p_isbn from 13 for 1)::integer;
end;
$function$;
revoke all on function public.is_valid_isbn13(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RLS: browser writes are denied; reads are self-scoped or manager-scoped.
-- The public catalogue is a deliberately limited view of available books only.
-- -----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.point_accounts enable row level security;
alter table public.admin_permissions enable row level security;
alter table public.books enable row level security;
alter table public.point_ledger enable row level security;
alter table public.book_categories enable row level security;

drop policy if exists profiles_read_self on public.profiles;
create policy profiles_read_self on public.profiles for select to authenticated
using (id = auth.uid() or public.has_admin_permission('points'));
drop policy if exists point_accounts_read_self_or_points_admin on public.point_accounts;
create policy point_accounts_read_self_or_points_admin on public.point_accounts for select to authenticated
using (user_id = auth.uid() or public.has_admin_permission('points'));
drop policy if exists admin_permissions_read_self_or_superadmin on public.admin_permissions;
create policy admin_permissions_read_self_or_superadmin on public.admin_permissions for select to authenticated
using (user_id = auth.uid() or public.is_super_admin());
drop policy if exists books_read_books_admin on public.books;
create policy books_read_books_admin on public.books for select to authenticated
using (public.has_admin_permission('books'));
drop policy if exists point_ledger_read_self_or_points_admin on public.point_ledger;
create policy point_ledger_read_self_or_points_admin on public.point_ledger for select to authenticated
using (user_id = auth.uid() or public.has_admin_permission('points'));

create or replace view public.public_available_books
with (security_barrier = true)
as
select b.id, b.isbn, b.title, b.author, b.cover_url, b.category, b.condition,
       b.points, b.area, b.created_at
from public.books as b
where b.status = 'available';

create or replace view public.public_book_categories
with (security_barrier = true)
as
select c.category_name as name, c.sort_order
from public.book_categories as c
where c.is_active;

-- -----------------------------------------------------------------------------
-- Read RPCs
-- -----------------------------------------------------------------------------

create or replace function public.rpc_admin_access()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  return pg_catalog.jsonb_build_object(
    'isSuperAdmin', public.is_super_admin(),
    'canManageBooks', public.has_admin_permission('books'),
    'canManagePoints', public.has_admin_permission('points'),
    'canViewAllRecords', public.has_admin_permission('all_records')
  );
end;
$function$;

create or replace function public.rpc_my_points()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $function$
declare v_user uuid := auth.uid(); v_result jsonb;
begin
  if v_user is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select pg_catalog.jsonb_build_object(
    'balance', coalesce((select a.balance from public.point_accounts as a where a.user_id = v_user), 0),
    'entries', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', q.id, 'userId', q.user_id, 'actorUserId', q.actor_user_id,
        'entryType', q.entry_type, 'delta', q.delta, 'balanceAfter', q.balance_after,
        'reason', q.reason, 'createdAt', q.created_at,
        'actorName', q.display_name, 'actorEmail', q.email
      ) order by q.created_at desc, q.id desc)
      from (
        select l.*, p.display_name, p.email
        from public.point_ledger as l
        left join public.profiles as p on p.id = l.actor_user_id
        where l.user_id = v_user
        order by l.created_at desc, l.id desc limit 100
      ) as q
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$;

create or replace function public.rpc_admin_list_members()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not public.is_super_admin() then
    raise exception 'Highest administrator permission required' using errcode = '42501';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', p.id,
    'name', coalesce(p.display_name, p.email),
    'email', p.email,
    'balance', coalesce(a.balance, 0),
    'isSuperAdmin', exists (select 1 from auth.users u where u.id = p.id and pg_catalog.lower(u.email) = 'shuzhuanzhan@gmail.com' and u.email_confirmed_at is not null),
    'canManageBooks', exists (select 1 from auth.users u where u.id = p.id and pg_catalog.lower(u.email) = 'shuzhuanzhan@gmail.com' and u.email_confirmed_at is not null) or exists (
      select 1 from public.admin_permissions ap where ap.user_id = p.id and ap.permission = 'books'),
    'canManagePoints', exists (select 1 from auth.users u where u.id = p.id and pg_catalog.lower(u.email) = 'shuzhuanzhan@gmail.com' and u.email_confirmed_at is not null) or exists (
      select 1 from public.admin_permissions ap where ap.user_id = p.id and ap.permission = 'points'),
    'canViewAllRecords', exists (select 1 from auth.users u where u.id = p.id and pg_catalog.lower(u.email) = 'shuzhuanzhan@gmail.com' and u.email_confirmed_at is not null) or exists (
      select 1 from public.admin_permissions ap where ap.user_id = p.id and ap.permission = 'all_records')
  ) order by p.created_at), '[]'::jsonb)
  into v_result
  from public.profiles as p
  left join public.point_accounts as a on a.user_id = p.id;
  return v_result;
end;
$function$;

create or replace function public.rpc_admin_point_accounts()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not public.has_admin_permission('points') then
    raise exception 'Point administrator permission required' using errcode = '42501';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', p.id, 'name', coalesce(p.display_name, p.email), 'email', p.email,
    'balance', coalesce(a.balance, 0)
  ) order by p.created_at), '[]'::jsonb)
  into v_result
  from public.profiles as p
  left join public.point_accounts as a on a.user_id = p.id;
  return v_result;
end;
$function$;

create or replace function public.rpc_admin_point_ledger(p_user_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not public.has_admin_permission('points') then
    raise exception 'Point administrator permission required' using errcode = '42501';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', q.id, 'userId', q.user_id, 'actorUserId', q.actor_user_id,
    'entryType', q.entry_type, 'delta', q.delta, 'balanceAfter', q.balance_after,
    'reason', q.reason, 'createdAt', q.created_at,
    'actorName', q.display_name, 'actorEmail', q.email
  ) order by q.created_at desc, q.id desc), '[]'::jsonb)
  into v_result
  from (
    select l.*, p.display_name, p.email
    from public.point_ledger as l
    left join public.profiles as p on p.id = l.actor_user_id
    where l.user_id = p_user_id
    order by l.created_at desc, l.id desc limit 100
  ) as q;
  return v_result;
end;
$function$;

create or replace function public.rpc_admin_records(p_page integer)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $function$
declare v_result jsonb; v_page integer := coalesce(p_page, 0);
begin
  if auth.uid() is null or not public.has_admin_permission('all_records') then
    raise exception 'All-records permission required' using errcode = '42501';
  end if;
  if v_page < 0 or v_page > 100000 then raise exception 'Invalid page' using errcode = '22023'; end if;
  with page_rows as (
    select l.*, m.display_name as member_name, m.email as member_email,
           a.display_name as actor_name, a.email as actor_email
    from public.point_ledger as l
    left join public.profiles as m on m.id = l.user_id
    left join public.profiles as a on a.id = l.actor_user_id
    where l.entry_type in ('intake', 'redemption')
    order by l.created_at desc, l.id desc
    limit 51 offset (v_page * 50)
  ), visible_rows as (
    select * from page_rows order by created_at desc, id desc limit 50
  )
  select pg_catalog.jsonb_build_object(
    'page', v_page,
    'hasMore', (select count(*) > 50 from page_rows),
    'entries', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', r.id, 'userId', r.user_id, 'actorUserId', r.actor_user_id,
        'entryType', r.entry_type, 'delta', r.delta, 'balanceAfter', r.balance_after,
        'reason', r.reason, 'createdAt', r.created_at,
        'memberName', r.member_name, 'memberEmail', r.member_email,
        'actorName', r.actor_name, 'actorEmail', r.actor_email
      ) order by r.created_at desc, r.id desc)
      from visible_rows as r
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$;

-- -----------------------------------------------------------------------------
-- Atomic mutation RPCs: book + points + ledger commit or roll back together.
-- -----------------------------------------------------------------------------

create or replace function public.rpc_intake_book(
  p_isbn text,
  p_title text,
  p_author text,
  p_cover_url text,
  p_category text,
  p_condition text,
  p_owner_id uuid,
  p_reason text default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $function$
declare
  v_actor uuid := auth.uid();
  v_isbn text := pg_catalog.upper(pg_catalog.regexp_replace(coalesce(p_isbn, ''), '[-[:space:]]', '', 'g'));
  v_title text := pg_catalog.btrim(coalesce(p_title, ''));
  v_author text := pg_catalog.btrim(coalesce(p_author, ''));
  v_category text := pg_catalog.btrim(coalesce(p_category, ''));
  v_condition text := pg_catalog.btrim(coalesce(p_condition, ''));
  v_cover_url text := nullif(pg_catalog.btrim(p_cover_url), '');
  v_points integer;
  v_book_id uuid;
  v_balance integer;
  v_reason text;
begin
  if v_actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.has_admin_permission('points') then
    raise exception 'Point administrator permission required' using errcode = '42501';
  end if;
  if not public.is_valid_isbn13(v_isbn) then raise exception '請輸入有效的 ISBN-13。' using errcode = '22023'; end if;
  if v_title = '' or pg_catalog.length(v_title) > 160 or v_category = '' or pg_catalog.length(v_category) > 80 then
    raise exception '書名或分類無效。' using errcode = '22023';
  end if;
  if not exists (select 1 from public.book_categories c where c.category_name = v_category and c.is_active) then
    raise exception '分類不存在或已停用，請重新選擇分類。' using errcode = '22023';
  end if;
  if pg_catalog.length(v_author) > 160 then raise exception '作者欄位過長。' using errcode = '22023'; end if;
  if v_condition not in ('輕微閱讀痕跡', '保存良好', '近全新') then
    raise exception '書況無效。' using errcode = '22023';
  end if;
  if v_cover_url is not null and v_cover_url !~ '^https://' then
    raise exception '封面網址必須使用 HTTPS。' using errcode = '22023';
  end if;
  v_points := case v_condition when '輕微閱讀痕跡' then 5 when '保存良好' then 10 when '近全新' then 15 end;
  v_reason := coalesce(nullif(pg_catalog.btrim(p_reason), ''),
    '服務點收書存點・《' || v_title || '》・ISBN ' || v_isbn);
  if pg_catalog.length(v_reason) > 500 then raise exception '流水原因不得超過 500 字。' using errcode = '22023'; end if;

  -- Unique ISBN + book insertion + account credit + ledger event are one transaction.
  insert into public.books
    (isbn, title, author, cover_url, category, condition, points, owner_id, intake_operator_id, status)
  values
    (v_isbn, v_title, v_author, v_cover_url, v_category, v_condition, v_points, p_owner_id, v_actor, 'available')
  returning id into v_book_id;

  update public.point_accounts
     set balance = balance + v_points
   where user_id = p_owner_id and balance <= 2147483647 - v_points
   returning balance into v_balance;
  if not found then
    if not exists (select 1 from public.point_accounts where user_id = p_owner_id) then
      raise exception '收書會員帳戶不存在。' using errcode = '23503';
    end if;
    raise exception '會員點數餘額已達上限。' using errcode = '22003';
  end if;

  insert into public.point_ledger (user_id, actor_user_id, entry_type, delta, balance_after, reason, book_id)
  values (p_owner_id, v_actor, 'intake', v_points, v_balance, v_reason, v_book_id);
  return pg_catalog.jsonb_build_object('bookId', v_book_id, 'isbn', v_isbn, 'points', v_points, 'balance', v_balance);
end;
$function$;

create or replace function public.rpc_redeem_book(p_book_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user uuid := auth.uid();
  v_title text;
  v_isbn text;
  v_points integer;
  v_balance integer;
begin
  if v_user is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_book_id is null then raise exception 'Book id is required' using errcode = '22023'; end if;

  -- Lock the book first: concurrent attempts cannot redeem one listing twice.
  select b.title, b.isbn, b.points into v_title, v_isbn, v_points
  from public.books as b where b.id = p_book_id and b.status = 'available' for update;
  if not found then raise exception '這本書已兌換或下架，請重新整理書架。' using errcode = 'P0002'; end if;

  select a.balance into v_balance from public.point_accounts as a where a.user_id = v_user for update;
  if not found then raise exception '會員點數帳戶不存在。' using errcode = 'P0002'; end if;
  if v_balance < v_points then raise exception '點數不足，無法兌換這本書。' using errcode = '22003'; end if;

  update public.point_accounts set balance = balance - v_points where user_id = v_user returning balance into v_balance;
  update public.books set status = 'redeemed', redeemer_id = v_user, redeemed_at = pg_catalog.now()
    where id = p_book_id;
  insert into public.point_ledger (user_id, actor_user_id, entry_type, delta, balance_after, reason, book_id)
  values (v_user, v_user, 'redemption', -v_points, v_balance,
          '點數兌換書籍・《' || v_title || '》・ISBN ' || v_isbn, p_book_id);
  return pg_catalog.jsonb_build_object('bookId', p_book_id, 'title', v_title, 'delta', -v_points, 'balance', v_balance);
end;
$function$;

create or replace function public.rpc_adjust_points(p_user_id uuid, p_delta integer, p_reason text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $function$
declare v_actor uuid := auth.uid(); v_balance integer; v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if v_actor is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.has_admin_permission('points') then
    raise exception 'Point administrator permission required' using errcode = '42501';
  end if;
  if p_user_id is null or p_delta is null or p_delta = 0 or v_reason = '' or pg_catalog.length(v_reason) > 500 then
    raise exception '會員、非零整數點數及調整原因皆為必填。' using errcode = '22023';
  end if;
  update public.point_accounts
     set balance = balance + p_delta
   where user_id = p_user_id
     and balance + p_delta >= 0
     and balance + p_delta <= 2147483647
   returning balance into v_balance;
  if not found then
    if not exists (select 1 from public.point_accounts where user_id = p_user_id) then
      raise exception '找不到會員點數帳戶。' using errcode = 'P0002';
    end if;
    raise exception '點數不足或調整後餘額超過上限。' using errcode = '22003';
  end if;
  insert into public.point_ledger (user_id, actor_user_id, entry_type, delta, balance_after, reason)
  values (p_user_id, v_actor, 'adjustment', p_delta, v_balance, v_reason);
  return pg_catalog.jsonb_build_object('userId', p_user_id, 'delta', p_delta, 'balance', v_balance);
end;
$function$;

create or replace function public.rpc_admin_update_book(
  p_book_id uuid,
  p_title text,
  p_author text,
  p_category text,
  p_condition text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $function$
declare v_title text := pg_catalog.btrim(coalesce(p_title, '')); v_author text := pg_catalog.btrim(coalesce(p_author, ''));
  v_category text := pg_catalog.btrim(coalesce(p_category, '')); v_points integer;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.has_admin_permission('books') then
    raise exception 'Book administrator permission required' using errcode = '42501';
  end if;
  if p_book_id is null or v_title = '' or pg_catalog.length(v_title) > 160 or
     pg_catalog.length(v_author) > 160 or v_category = '' or pg_catalog.length(v_category) > 80 then
    raise exception '書目欄位無效。' using errcode = '22023';
  end if;
  if p_condition not in ('輕微閱讀痕跡', '保存良好', '近全新') then
    raise exception '書況無效。' using errcode = '22023';
  end if;
  if not exists (select 1 from public.book_categories c where c.category_name = v_category and c.is_active)
     and not exists (select 1 from public.books b where b.id = p_book_id and b.category = v_category) then
    raise exception '分類不存在或已停用，請重新選擇分類。' using errcode = '22023';
  end if;
  v_points := case p_condition when '輕微閱讀痕跡' then 5 when '保存良好' then 10 when '近全新' then 15 end;
  update public.books set title = v_title, author = v_author, category = v_category,
      condition = p_condition, points = v_points
  where id = p_book_id and status <> 'redeemed';
  if not found then raise exception '找不到書籍或書籍已兌換。' using errcode = 'P0002'; end if;
  return pg_catalog.jsonb_build_object('bookId', p_book_id, 'points', v_points);
end;
$function$;

create or replace function public.rpc_admin_set_book_status(p_book_id uuid, p_status text)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.has_admin_permission('books') then
    raise exception 'Book administrator permission required' using errcode = '42501';
  end if;
  if p_status not in ('available', 'hidden') then raise exception '狀態無效。' using errcode = '22023'; end if;
  update public.books set status = p_status where id = p_book_id and status <> 'redeemed';
  if not found then raise exception '找不到書籍或書籍已兌換。' using errcode = 'P0002'; end if;
  return p_book_id;
end;
$function$;

create or replace function public.rpc_admin_list_book_categories()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $function$
declare v_result jsonb;
begin
  if auth.uid() is null or not public.has_admin_permission('books') then
    raise exception 'Book administrator permission required' using errcode = '42501';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'name', c.category_name, 'active', c.is_active, 'sortOrder', c.sort_order
  ) order by c.sort_order, c.category_name), '[]'::jsonb)
  into v_result from public.book_categories as c;
  return v_result;
end;
$function$;

create or replace function public.rpc_admin_save_book_category(p_name text, p_old_name text default null)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public
as $function$
declare
  v_name text := pg_catalog.btrim(coalesce(p_name, ''));
  v_old_name text := nullif(pg_catalog.btrim(coalesce(p_old_name, '')), '');
  v_sort_order integer;
begin
  if auth.uid() is null or not public.has_admin_permission('books') then
    raise exception 'Book administrator permission required' using errcode = '42501';
  end if;
  if v_name = '' or pg_catalog.length(v_name) > 80 then
    raise exception '分類名稱須為 1 至 80 個字元。' using errcode = '22023';
  end if;

  if v_old_name is null then
    if exists (select 1 from public.book_categories c where pg_catalog.lower(c.category_name) = pg_catalog.lower(v_name)) then
      raise exception '分類名稱已存在。' using errcode = '23505';
    end if;
    select coalesce(pg_catalog.max(c.sort_order), 0) + 10 into v_sort_order from public.book_categories as c;
    insert into public.book_categories (category_name, sort_order) values (v_name, v_sort_order);
    return true;
  end if;

  perform 1 from public.book_categories c where c.category_name = v_old_name for update;
  if not found then raise exception '找不到要修改的分類。' using errcode = 'P0002'; end if;
  if pg_catalog.lower(v_name) = pg_catalog.lower(v_old_name) then return true; end if;
  if exists (select 1 from public.book_categories c where pg_catalog.lower(c.category_name) = pg_catalog.lower(v_name)) then
    raise exception '分類名稱已存在。' using errcode = '23505';
  end if;

  update public.books set category = v_name where category = v_old_name;
  update public.book_categories set category_name = v_name where category_name = v_old_name;
  return true;
end;
$function$;

create or replace function public.rpc_admin_set_book_category_active(p_name text, p_active boolean)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() is null or not public.has_admin_permission('books') then
    raise exception 'Book administrator permission required' using errcode = '42501';
  end if;
  if p_name is null or p_active is null then raise exception '分類名稱或狀態無效。' using errcode = '22023'; end if;
  lock table public.book_categories in share row exclusive mode;
  perform 1 from public.book_categories c where c.category_name = p_name for update;
  if not found then raise exception '找不到分類。' using errcode = 'P0002'; end if;
  if not p_active and (select pg_catalog.count(*) from public.book_categories c where c.is_active and c.category_name <> p_name) = 0 then
    raise exception '至少要保留一個啟用中的分類。' using errcode = '22023';
  end if;
  update public.book_categories set is_active = p_active where category_name = p_name;
  return true;
end;
$function$;

create or replace function public.rpc_admin_set_permissions(
  p_user_id uuid,
  p_can_manage_books boolean,
  p_can_manage_points boolean,
  p_can_view_all_records boolean
)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public
as $function$
declare v_target_email text; v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.is_super_admin() then
    raise exception 'Only the highest administrator may delegate permissions' using errcode = '42501';
  end if;
  select p.email into v_target_email from public.profiles as p where p.id = p_user_id for update;
  if not found then raise exception '找不到會員帳戶。' using errcode = 'P0002'; end if;
  if pg_catalog.lower(v_target_email) = 'shuzhuanzhan@gmail.com' then
    raise exception '最高管理員的權限固定，不可從此處變更。' using errcode = '22023';
  end if;
  delete from public.admin_permissions where user_id = p_user_id;
  if coalesce(p_can_manage_books, false) then
    insert into public.admin_permissions (user_id, permission, granted_by) values (p_user_id, 'books', v_actor);
  end if;
  if coalesce(p_can_manage_points, false) then
    insert into public.admin_permissions (user_id, permission, granted_by) values (p_user_id, 'points', v_actor);
  end if;
  if coalesce(p_can_view_all_records, false) then
    insert into public.admin_permissions (user_id, permission, granted_by) values (p_user_id, 'all_records', v_actor);
  end if;
  return true;
end;
$function$;

-- Default function privileges include PUBLIC; revoke explicitly, then grant only needed roles.
revoke all on function public.rpc_admin_access() from public, anon;
revoke all on function public.rpc_my_points() from public, anon;
revoke all on function public.rpc_admin_list_members() from public, anon;
revoke all on function public.rpc_admin_point_accounts() from public, anon;
revoke all on function public.rpc_admin_point_ledger(uuid) from public, anon;
revoke all on function public.rpc_admin_records(integer) from public, anon;
revoke all on function public.rpc_intake_book(text, text, text, text, text, text, uuid, text) from public, anon;
revoke all on function public.rpc_redeem_book(uuid) from public, anon;
revoke all on function public.rpc_adjust_points(uuid, integer, text) from public, anon;
revoke all on function public.rpc_admin_update_book(uuid, text, text, text, text) from public, anon;
revoke all on function public.rpc_admin_set_book_status(uuid, text) from public, anon;
revoke all on function public.rpc_admin_list_book_categories() from public, anon;
revoke all on function public.rpc_admin_save_book_category(text, text) from public, anon;
revoke all on function public.rpc_admin_set_book_category_active(text, boolean) from public, anon;
revoke all on function public.rpc_admin_set_permissions(uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.rpc_admin_access() to authenticated;
grant execute on function public.rpc_my_points() to authenticated;
grant execute on function public.rpc_admin_list_members() to authenticated;
grant execute on function public.rpc_admin_point_accounts() to authenticated;
grant execute on function public.rpc_admin_point_ledger(uuid) to authenticated;
grant execute on function public.rpc_admin_records(integer) to authenticated;
grant execute on function public.rpc_intake_book(text, text, text, text, text, text, uuid, text) to authenticated;
grant execute on function public.rpc_redeem_book(uuid) to authenticated;
grant execute on function public.rpc_adjust_points(uuid, integer, text) to authenticated;
grant execute on function public.rpc_admin_update_book(uuid, text, text, text, text) to authenticated;
grant execute on function public.rpc_admin_set_book_status(uuid, text) to authenticated;
grant execute on function public.rpc_admin_list_book_categories() to authenticated;
grant execute on function public.rpc_admin_save_book_category(text, text) to authenticated;
grant execute on function public.rpc_admin_set_book_category_active(text, boolean) to authenticated;
grant execute on function public.rpc_admin_set_permissions(uuid, boolean, boolean, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- Grants: authenticated SELECT remains subject to RLS; no client table mutations.
-- Public visitors may read only the curated available-book view.
-- -----------------------------------------------------------------------------

revoke all on public.profiles, public.point_accounts, public.admin_permissions, public.books, public.point_ledger, public.book_categories
  from public, anon, authenticated;
grant select on public.profiles, public.point_accounts, public.admin_permissions, public.books, public.point_ledger
  to authenticated;
grant select on public.public_available_books to anon, authenticated;
grant select on public.public_book_categories to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.profiles, public.point_accounts, public.admin_permissions, public.books, public.point_ledger, public.book_categories
  from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Public cover images. Client compresses to <= 409600 bytes before upload.
-- Upload requires points permission (service-point intake); no client UPDATE/DELETE.
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('book-covers', 'book-covers', true, 409600,
        array['image/jpeg', 'image/png', 'image/webp']::text[])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists book_covers_public_read on storage.objects;
create policy book_covers_public_read on storage.objects for select to anon, authenticated
using (bucket_id = 'book-covers');
drop policy if exists book_covers_point_admin_upload on storage.objects;
create policy book_covers_point_admin_upload on storage.objects for insert to authenticated
with check (
  bucket_id = 'book-covers'
  and public.has_admin_permission('points')
  and (storage.foldername(name))[1] = auth.uid()::text
);
-- Intentionally no client UPDATE/DELETE policy: use unique upload paths.

-- -----------------------------------------------------------------------------
-- One-time bootstrap for the highest administrator. Safe to rerun after sign-up.
-- -----------------------------------------------------------------------------

do $bootstrap$
declare v_user_id uuid;
begin
  select u.id into v_user_id from auth.users as u
  where pg_catalog.lower(u.email) = 'shuzhuanzhan@gmail.com'
    and u.email_confirmed_at is not null
  order by u.created_at limit 1;
  if v_user_id is null then
    raise notice 'BookLoop bootstrap skipped: sign up and verify shuzhuanzhan@gmail.com, then rerun this block.';
  else
    insert into public.admin_permissions (user_id, permission)
    values (v_user_id, 'books'), (v_user_id, 'points'), (v_user_id, 'all_records')
    on conflict (user_id, permission) do nothing;
  end if;
end;
$bootstrap$;

commit;

-- 新管理員設定欄位：public.admin_permissions.permission。
-- 僅最高管理員可用 rpc_admin_set_permissions 委派；可於 SQL Editor 手動新增：
-- insert into public.admin_permissions (user_id, permission, granted_by)
-- values ('<AUTH_USER_UUID>', 'books'|'points'|'all_records', '<SUPERADMIN_UUID>');
