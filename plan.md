# 書轉站 Cloudflare Pages + Supabase 匯出版計畫

## 目標與邊界

交付一份可獨立部署的純前端 Static/SPA 原始碼副本，後端資料與登入改接 Supabase Auth、Postgres 與 Storage。此匯出副本位於 `/home/ubuntu/bookloop-cloudflare-supabase`；不修改、不提交、不發布目前 Manus 正式站。Supabase URL 與 anon/publishable key 只由 `.env` 或 Cloudflare Pages 環境變數注入，絕不含 service_role key。

## 架構與模組

- `client/src/components/ConnectedHome.tsx`：沿用書轉站現有書架、搜尋／分類、點數錢包、兌換確認、服務點收書及管理工作台介面；以 React Query 接 Supabase API 模組。
- `client/src/lib/supabase.ts`、`supabaseApi.ts`：建立 Supabase browser client；集中書目、會員、帳本與管理操作，所有變更經資料庫 RPC。
- `client/src/_core/hooks/useAuth.ts` 與 `client/src/const.ts`：改用 Supabase email magic-link session。
- `client/src/components/ServiceIntakeForm.tsx`、`BookCoverScanner.tsx`、`bookCoverPerspective.ts`、`bookMetadata.ts`：保留 ISBN 條碼相機、Google Books/Open Library 書目查詢、封面拍攝四角偵測與透視校正；上傳前 JPEG 壓縮至 400 KiB 以下。
- `client/src/components/AdminControls.tsx`、`BookshelfAdmin.tsx`：以 Supabase RPC 管理員權限、會員點數、帳本流水、全站收換書紀錄、書籍修改／上下架。
- `supabase/schema.sql`：profiles、books、admin_permissions、point_accounts、point_ledger、RLS、原子交易 RPC 與 `book-covers` bucket/policy。
- Vite 輸出 `dist/`；`client/public/_redirects` 提供 Cloudflare Pages SPA fallback。

## 權限與資料原則

最高管理員以已驗證 `shuzhuanzhan@gmail.com` 身分啟用；一般管理員的 `books`、`points`、`all_records` 權限彼此獨立，「檢視全站紀錄」不隱含其他權限。瀏覽器無資料表直接寫入權限；收書入帳、兌換扣點、點數調整、書目修改、上／下架及權限委派都由 SECURITY DEFINER RPC 在資料庫檢查身分、權限並原子提交。點數級距沿用輕微閱讀痕跡 5 點、保存良好 10 點、近全新 15 點。

## 建置與環境

Cloudflare Pages 根目錄為專案根目錄；Build command：`corepack enable && pnpm install --frozen-lockfile && pnpm build`；Build output directory：`dist`。部署環境設定 `NODE_VERSION=22`、`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`；Supabase Auth URL Configuration 需加入 Pages 網域的允許 redirect URL。
