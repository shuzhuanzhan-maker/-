# Cloudflare Pages + Supabase 匯出版狀態

## 已完成

- Supabase schema、RLS、Auth profile trigger、權限 RPC、Storage policies 與原子點數／收書／兌換交易位於 `supabase/schema.sql`。
- React Query 與 Supabase API 連接公開書架、會員點數、收書、兌換、書籍管理、點數調整、權限分派及全站收換書紀錄。
- Supabase magic-link Auth、環境變數範本、封面照片 JPEG 壓縮至 400 KiB、`book-covers` Storage bucket 均已加入。
- Vite 輸出 `dist/`，Cloudflare Pages SPA fallback 位於 `client/public/_redirects`；部署指令與管理員設定寫在 README。
- ISBN 條碼掃描、Google Books/Open Library 查詢、書封相機掃描及透視校正模組仍保留。

## 驗證

- `pnpm check`：通過。
- `pnpm test`：3 個測試檔、14 項測試通過。
- `pnpm build`：Vite production build 通過，產生 `dist/`。
- 尚未連接 live Supabase 專案；部署前須設定 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`，並執行 schema 與 Auth redirect 設定。
