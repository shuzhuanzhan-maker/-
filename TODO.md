# 書轉站｜Supabase 匯出包狀態

## 已完成

- Supabase schema、RLS、Auth profile trigger、權限 RPC、Storage policies 與原子點數／收書／兌換交易位於 `supabase/schema.sql`。
- React Query 與 Supabase API 連接公開書架、會員點數、收書、兌換、書籍管理、點數調整、權限分派及全站收換書紀錄。
- 管理員權限名單、點數調整會員和服務點收書會員皆可用姓名、信箱或會員 ID 搜尋。
- 書架分類存於 Supabase。書籍管理員可新增、改名、停用和重新啟用分類；改名會同步既有書目，停用不會刪除書籍或交易紀錄。既有書籍引用的自訂分類會在初始化時保留。
- Supabase magic-link Auth、環境變數範本、封面照片 JPEG 壓縮至 400 KiB、`book-covers` Storage bucket 均已加入。
- Vite 靜態輸出目錄為 `dist/`；`vercel.json` 提供 SPA rewrite，`client/public/_redirects` 保留 Cloudflare Pages fallback。
- ISBN 條碼掃描、Google Books/Open Library 查詢、書封相機掃描及透視校正模組仍保留。

## 驗證與部署

- `pnpm check`：通過。
- `pnpm test`：4 個測試檔、18 項測試通過。
- `pnpm build`：Vite production build 通過；既有 OpenCV 套件會產生大型 chunk 警告。
- 尚未連接 live Supabase 專案；部署前須設定 `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`，執行 schema 並設定 Auth redirect URLs。
- 匯出包未部署到使用者提供的 Vercel 網址；Vercel build 與環境設定寫在 `README.md`。
