# 書轉站｜GitHub + Vercel + Supabase

書轉站是 React、TypeScript、Vite 純前端 SPA。會員登入使用 Supabase Auth magic link；書目、點數帳本和管理權限存於 Supabase Database；封面照片放在 Supabase Storage。點數入帳、兌換、人工調整皆透過 PostgreSQL RPC 在單一資料庫交易中完成。

## 用 ZIP 更新 GitHub 原始碼

這份 ZIP 的檔案已放在 repository 根目錄結構，可用來更新原有網站程式。先下載並解壓 ZIP；不要把 `.zip` 檔本身上傳成 repository 的單一檔案，Vercel 不會把它當成網站原始碼建置。

先在 GitHub 建立備份分支，再把解壓後的檔案和資料夾放到現有 repository 根目錄，覆蓋同名程式檔並保留 `.git` 目錄。提交並推送至 Vercel 已連結的分支後，Vercel 會依現有 Git 整合自動建置。ZIP 不含 `node_modules`、`dist` 或任何 Supabase 密鑰。

Supabase 的環境變數要在 Vercel 專案設定中另外加入。資料庫要在 Supabase SQL Editor 執行 [`supabase/schema.sql`](supabase/schema.sql)；以下列出完整設定步驟。

## 開始前：設定 Supabase

1. 在 Supabase 建立專案，於 SQL Editor 執行 [`supabase/schema.sql`](supabase/schema.sql)。這會建立 Auth profile trigger、書籍與點數資料表、書架分類資料表、RLS、RPC、最高管理員 bootstrap，以及 `book-covers` Storage bucket。
2. 到 Supabase Project Settings → API 複製 Project URL 與 anon/publishable key。不要使用 `service_role` key，也不要把它加入任何 `VITE_` 環境變數。
3. 到 Supabase Auth → URL Configuration 加入正式網站的 Site URL 與 Redirect URLs，例如 `https://shuzhuanzhan.vercel.app` 及 `https://shuzhuanzhan.vercel.app/**`。Magic link 會回到網站根路徑 `/`。
4. 使用 `shuzhuanzhan@gmail.com` 註冊並完成信箱驗證。若在帳號註冊前已執行 Schema，請於 SQL Editor 重跑 Schema 最後的 bootstrap 區塊，或重跑整份可重複執行的 Schema。

## 部署到 Vercel

將此專案根目錄匯入 Vercel。專案使用 Vite，根目錄為 repository root。部署設定如下：

| 設定 | 值 |
| --- | --- |
| Framework Preset | Vite |
| Root Directory | `.`（專案根目錄） |
| Install Command | `pnpm install --frozen-lockfile` |
| Build Command | `pnpm build` |
| Output Directory | `dist` |
| Node.js | 22 或更新版本 |

在 Vercel 專案 Settings → Environment Variables 加入下列兩個值，並套用到需要的 Production、Preview 環境：

| 變數 | 內容 |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase Project URL，例如 `https://your-project.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon/publishable key |

這兩個值會編入瀏覽器 bundle，屬公開設定。資料安全依賴 RLS 與 RPC 權限檢查。切勿放入 `service_role`、資料庫密碼或其他伺服器密鑰。根目錄的 `vercel.json` 已設定 SPA rewrite，讓重新整理頁面時仍由 Vite 的 `index.html` 處理。

若使用自訂網域，也要把該網域加入 Supabase Auth 的 Site URL／Redirect URLs，並重新部署網站。

## 以 Cloudflare Pages 部署

本專案仍可部署到 Cloudflare Pages，使用相同的環境變數。Build command 為 `corepack enable && pnpm install --frozen-lockfile && pnpm build`，Build output directory 為 `dist`，Node.js 需為 22 或更新版本。`client/public/_redirects` 已提供 Pages SPA fallback。

## 本機檢查與建置

```bash
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env.local
# 編輯 .env.local，填入 VITE_SUPABASE_URL 與 VITE_SUPABASE_ANON_KEY
pnpm check
pnpm test
pnpm build
pnpm preview
```

`pnpm build` 產生 `dist/` 靜態網站。尚未設定 Supabase 環境變數時仍可編譯，但會員資料操作會提示設定連線資訊。

## 最高管理員與權限分派

最高管理員固定為已驗證的 `shuzhuanzhan@gmail.com`，資料庫會依 Supabase Auth 使用者 email 判定，並自動視為擁有全部權限。新使用者登入後，最高管理員可在「管理工作台」搜尋會員姓名、信箱或 ID，再分別授予管理權限。

權限欄位位於 `public.admin_permissions.permission`。可用值為 `books`（管理書籍與共用書架分類）、`points`（點數調整與服務點收書）和 `all_records`（只查看全站收書／換書紀錄）。授權只應由最高管理員進行；`all_records` 不會自動取得書籍或點數管理權。

手動 SQL 授權時，先從 `auth.users` 找到新帳號的 UUID，再執行：

```sql
insert into public.admin_permissions (user_id, permission, granted_by)
values
  ('<新管理員的 auth.users.id>', 'books', '<最高管理員的 auth.users.id>'),
  ('<新管理員的 auth.users.id>', 'points', '<最高管理員的 auth.users.id>'),
  ('<新管理員的 auth.users.id>', 'all_records', '<最高管理員的 auth.users.id>');
```

只插入需要授予的列。一般管理員不能授權或撤銷他人權限。

## 書籍分類

書籍管理員可在「共用書架管理」新增分類、修改既有名稱、停用或重新啟用分類。分類改名會在同一資料庫交易中同步更新既有書目；停用分類不刪除書籍或交易紀錄，但不會出現在共用書架與收書表單的新選項中。至少保留一個啟用中的分類。

## 封面照片與交易安全

收書表單會在瀏覽器把 JPEG、PNG 或 WebP 照片轉成 JPEG，並在上傳前壓到 400 KiB（409,600 bytes）以下。Storage bucket 名稱是 `book-covers`。Schema 將 bucket 設為公開讀取、限制單檔 409,600 bytes，並只允許點數管理員上傳。

資料表禁止前端直接新增、修改或刪除。瀏覽器只能讀公開上架書籍與有效分類 view；會員餘額、書籍兌換、服務點收書及管理操作均經 RPC 檢查登入身份與權限。點數流水為 append-only。

## 網域與搜尋引擎

`client/public/robots.txt` 允許爬取網站。設定正式自訂網域後，可建立 `client/public/sitemap.xml`，並在 `robots.txt` 加上該網域的絕對 sitemap URL。
