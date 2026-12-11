# 書轉站｜Cloudflare Pages + Supabase

書轉站是 React、TypeScript、Vite 純前端 SPA。會員登入使用 Supabase Auth magic link；書目、點數帳本和管理權限存於 Supabase Database；封面照片放在 Supabase Storage。點數入帳、兌換、人工調整皆透過 PostgreSQL RPC 在單一資料庫交易中完成。

## 需要先備妥的檔案與服務

1. 在 Supabase 建立專案，於 SQL Editor 執行 [`supabase/schema.sql`](supabase/schema.sql)。這會建立 Auth profile trigger、書籍與點數資料表、RLS、RPC、最高管理員 bootstrap，以及 `book-covers` Storage bucket。
2. 到 Supabase Project Settings → API 複製 Project URL 與 anon/publishable key。不要使用 `service_role` key，也不要把它加入任何 `VITE_` 環境變數。
3. 先在 Supabase Auth → URL Configuration 加入部署站的 Site URL 和 Redirect URLs，例如 `https://<你的-pages 網域>/*`。Magic link 回跳網址是目前網站的根網址 `/`。
4. 使用 `shuzhuanzhan@gmail.com` 註冊並完成信箱驗證。若先前在該帳號註冊前已執行 schema，請在 SQL Editor 重跑 schema 最後的 bootstrap 區塊，或重新執行整份可重跑的 schema。

## Cloudflare Pages 設定

| 設定 | 值 |
| --- | --- |
| Framework preset | Vite |
| Build command | `corepack enable && pnpm install --frozen-lockfile && pnpm build` |
| Build output directory | `dist` |
| Root directory | `/`（本專案根目錄） |
| Node.js | 22 或更新版本 |

在 Pages 專案 Settings → Variables and Secrets 設定下列變數，再觸發新建置：

| 變數 | 內容 |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase Project URL，例如 `https://your-project.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon/publishable key |

這兩個值會編入瀏覽器 bundle，屬公開設定。資料安全依賴 RLS 與受權限檢查的 RPC。切勿放入 `service_role`、資料庫密碼或其他伺服器密鑰。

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

`pnpm build` 產生 `dist/`，其中含 Cloudflare Pages 的 `_redirects` SPA fallback。未設定 Supabase 連線時仍可編譯，但會員資料操作會提示設定環境變數。

## 首位最高管理員與權限分派

最高管理員固定為已驗證的 `shuzhuanzhan@gmail.com`，資料庫會依 Auth 使用者 email 判定，並自動視為擁有全部權限。新使用者登入後，最高管理員可在「管理工作台」分別授予權限。

權限欄位位於 `public.admin_permissions.permission`，每列搭配 `user_id`。可用值為 `books`（管理書籍）、`points`（點數調整與服務點收書）和 `all_records`（只查看全站收書／換書紀錄）。授權只應由最高管理員進行；`all_records` 不會自動取得書籍或點數管理權。

手動 SQL 授權時，先從 `auth.users` 找到新帳號的 UUID，再執行：

```sql
insert into public.admin_permissions (user_id, permission, granted_by)
values
  ('<新管理員的 auth.users.id>', 'books', '<最高管理員的 auth.users.id>'),
  ('<新管理員的 auth.users.id>', 'points', '<最高管理員的 auth.users.id>'),
  ('<新管理員的 auth.users.id>', 'all_records', '<最高管理員的 auth.users.id>');
```

只插入需要授予的列。一般管理員不能授權或撤銷他人權限。

## 封面照片與交易安全

收書表單會在瀏覽器把 JPEG、PNG 或 WebP 照片轉成 JPEG，並在上傳前壓到 400 KiB（409,600 bytes）以下。Storage bucket 名稱是 `book-covers`。Schema 將 bucket 設為公開讀取、限制單檔 409,600 bytes，並只允許點數管理員上傳。

資料表禁止前端直接新增、修改或刪除。瀏覽器只能讀公開上架書籍 view；會員餘額、書籍兌換、服務點收書及管理操作均經 RPC 檢查登入身份與獨立權限。點數流水為 append-only。

## 網域與搜尋引擎

`client/public/robots.txt` 允許爬取網站。由於 Pages 專案實際網域需由部署者選定，匯出副本不會指向舊 Manus 網址，也不會放入假的 sitemap 網域。設定正式自訂網域後，可建立 `client/public/sitemap.xml`，並在 `robots.txt` 加上該網域的絕對 sitemap URL。
