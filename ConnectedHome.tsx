import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpLeft, BookOpen, Check, CircleHelp, Coins, Library, LogOut, MapPin, Search, ScanLine, Settings2, ShieldCheck, UserRound, X } from "lucide-react";
import { startLogin } from "@/const";
import { useAuth } from "@/_core/hooks/useAuth";
import { AdminControls } from "@/components/AdminControls";
import { BookshelfAdmin } from "@/components/BookshelfAdmin";
import { ServiceIntakeForm } from "@/components/ServiceIntakeForm";
import { getAdminAccess, getMyPoints, listBookCategories, listCatalog, redeemBook, type Book } from "@/lib/supabaseApi";

const ALL_CATEGORIES = "全部好書";
const covers = ["春日\n來信", "慢慢\n長大", "綠色\n星球", "夜讀\n時光", "設計\n日常", "童年\n冒險"];
type View = "browse" | "deposit" | "wallet" | "admin";

function dateLabel(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat("zh-TW", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

export function ConnectedHome() {
  const { user, loading: authLoading, isAuthenticated, logout } = useAuth();
  const queryClient = useQueryClient();
  const categoriesQuery = useQuery({ queryKey: ["book-categories"], queryFn: listBookCategories });
  const catalog = useQuery({
    queryKey: ["books", "catalog"],
    queryFn: listCatalog,
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const wallet = useQuery({ queryKey: ["points", "me"], queryFn: getMyPoints, enabled: isAuthenticated });
  const access = useQuery({ queryKey: ["admin", "access"], queryFn: getAdminAccess, enabled: isAuthenticated });
  const canManageBooks = access.data?.canManageBooks ?? false;
  const canManagePoints = access.data?.canManagePoints ?? false;
  const canViewAllRecords = access.data?.canViewAllRecords ?? false;
  const canManageAny = canManageBooks || canManagePoints || canViewAllRecords;
  const [view, setView] = useState<View>("browse");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    if (category && categoriesQuery.data && !categoriesQuery.data.includes(category)) setCategory(null);
  }, [category, categoriesQuery.data]);

  const filteredBooks = useMemo(() => (catalog.data ?? []).filter((book) => {
    const matchesCategory = category === null || book.category === category;
    const query = search.trim().toLocaleLowerCase();
    return matchesCategory && (!query || [book.title, book.author, book.category, book.area].some((value) => value.toLocaleLowerCase().includes(query)));
  }), [catalog.data, category, search]);
  const balance = wallet.data?.balance ?? 0;
  const redeems = wallet.data?.entries.filter((entry) => entry.entryType === "redemption").length ?? 0;
  const deposits = wallet.data?.entries.filter((entry) => entry.entryType === "intake").length ?? 0;

  const redeem = useMutation({
    mutationFn: ({ bookId }: { bookId: string }) => redeemBook(bookId),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["points", "me"] });
      void queryClient.invalidateQueries({ queryKey: ["books", "catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "records"] });
      setSelectedBook(null);
      setToast(`兌換完成：《${result.title}》已扣除 ${Math.abs(result.delta)} 點，餘額 ${result.balance} 點。`);
    },
    onError: (error) => setToast(error.message),
  });

  const switchView = (next: View) => {
    setView(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 3000);
  };

  return <div className="site-shell connected-shell">
    <div className={`demo-ribbon ${isAuthenticated ? "connected-ribbon" : ""}`}>
      <ShieldCheck size={13} />
      {isAuthenticated ? <>伺服器會員模式 <span>書架、點數與兌換共用正式帳本</span></> : <>瀏覽共用書架 <span>登入後才能查看會員點數與兌換書籍</span></>}
    </div>
    <header className="site-header connected-header">
      <button className="connected-brand" onClick={() => switchView("browse")}><span className="brand-mark"><BookOpen size={21} /><i /></span><span className="brand-name">書轉站<span className="brand-period">.</span><small>讓好書繼續旅行</small></span></button>
      <nav className="main-nav connected-nav" aria-label="主要導覽">
        <button className={`nav-link ${view === "browse" ? "active" : ""}`} onClick={() => switchView("browse")}><Library size={16} /><span>共用書架</span></button>
        <button className={`nav-link ${view === "deposit" ? "active" : ""}`} onClick={() => switchView("deposit")}><ScanLine size={16} /><span>服務點收書</span></button>
        <button className={`nav-link ${view === "wallet" ? "active" : ""}`} onClick={() => switchView("wallet")}><Coins size={16} /><span>我的點數</span>{isAuthenticated && <span className="nav-balance">{wallet.isLoading ? "…" : balance}</span>}</button>
        {canManageAny && <button className={`nav-link ${view === "admin" ? "active" : ""}`} onClick={() => switchView("admin")}><Settings2 size={16} /><span>管理工作台</span></button>}
      </nav>
      <div className="header-actions connected-header-actions">
        {isAuthenticated ? <button className="wallet-chip" onClick={() => switchView("wallet")}><span className="wallet-chip-icon"><Coins size={17} /></span><span><small>正式帳本餘額</small><strong>{wallet.isLoading ? "…" : balance}<i> 點</i></strong></span></button> : <button className="wallet-chip" onClick={startLogin}><span className="wallet-chip-icon"><UserRound size={17} /></span><span><small>會員功能</small><strong>信箱登入</strong></span></button>}
        <button className="login-button" onClick={() => isAuthenticated ? void logout() : startLogin()}><span className="login-avatar">{isAuthenticated ? <LogOut size={14} /> : <UserRound size={15} />}</span><span>{isAuthenticated ? (user?.email || user?.name || "登出") : "信箱登入"}</span></button>
      </div>
    </header>

    <main>
      {view === "browse" && <>
        <section className="connected-hero"><div><div className="eyebrow"><span className="eyebrow-line" /> SECOND LIFE, NEW STORIES</div><h1>舊書換點數，<br /><em>點數換新書。</em></h1><p>收書由服務點人員核實入帳，點數可兌換其他會員送來的書。</p><div className="hero-ctas"><button className="button-primary" onClick={() => switchView("deposit")}>服務點收書流程 <ScanLine size={15} /></button><button className="button-text" onClick={() => document.getElementById("connected-shelf")?.scrollIntoView({ behavior: "smooth" })}>瀏覽共用書架 <ArrowRight size={15} /></button></div></div><div className="connected-hero-card"><BookOpen size={25} /><strong>同級收書與兌換點數一致</strong><span>依書況存入 5／10／15 點</span></div></section>
        <section className="book-section connected-books" id="connected-shelf"><div className="section-heading"><div><div className="eyebrow section-eyebrow"><span className="eyebrow-line" /> SHARED BOOKSHELF</div><h2>共用書架，<em>書友一起流轉。</em></h2><p>顯示已由服務點確認並登記的實際書籍。</p></div>{canManageBooks && <button className="manage-books-button" onClick={() => switchView("admin")}>管理書架 <Settings2 size={14} /></button>}</div>
          <div className="book-controls"><div className="category-tabs" role="group" aria-label="書籍分類"><button className={`category-tab ${category === null ? "selected" : ""}`} onClick={() => setCategory(null)}>{ALL_CATEGORIES}</button>{categoriesQuery.data?.map((item) => <button key={item} className={`category-tab ${category === item ? "selected" : ""}`} onClick={() => setCategory(item)}>{item}</button>)}</div><label className="search-box"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜尋書名、作者或地區" aria-label="搜尋書名、作者或地區" />{search && <button aria-label="清除搜尋" onClick={() => setSearch("")}><X size={14} /></button>}</label></div>
          {categoriesQuery.error && <p className="category-load-error" role="alert">分類清單載入失敗：{categoriesQuery.error.message}</p>}
          <div className="shelf-caption"><span><strong>{filteredBooks.length}</strong> 本實際庫存</span><span className="sort-note"><ShieldCheck size={13} /> 共用伺服器資料</span></div>
          {catalog.isLoading ? <div className="empty-state"><BookOpen size={24} /><strong>正在載入共用書架…</strong></div> : catalog.error ? <div className="empty-state"><CircleHelp size={24} /><strong>目前無法載入書架</strong><span>{catalog.error.message}</span><button onClick={() => void catalog.refetch()}>重新載入</button></div> : filteredBooks.length ? <div className="book-grid">{filteredBooks.map((book, index) => <article className="book-card" key={book.id}><div className="book-card-art"><div className={`book-cover cover-${index % 6}`}><span className="cover-mark"><BookOpen size={15} /></span><span className="cover-kicker">A BOOK TO PASS ALONG</span><span className="cover-title">{covers[index % 6].split("\n").map((line) => <span key={line}>{line}</span>)}</span><span className="cover-rule" /><span className="cover-author">BOOKLOOP</span>{book.coverUrl && <img className="book-cover-photo" src={book.coverUrl} alt={`《${book.title}》封面`} onError={(event) => { event.currentTarget.style.display = "none"; }} />}</div></div><div className="book-card-info"><div className="book-meta"><span>{book.category}</span><span className="meta-dot">·</span><span>{book.condition}</span></div><h3>{book.title}</h3><p className="book-author">{book.author || "作者資料待補"}</p><div className="book-owner"><span className="owner-avatar"><BookOpen size={10} /></span><span>書友提供</span><span className="owner-sep">·</span><MapPin size={12} /><span>{book.area}</span></div><div className="book-card-bottom"><div className="book-cost"><Coins size={16} /><strong>{book.points}</strong><span>點</span></div><button className="exchange-button" onClick={() => isAuthenticated ? setSelectedBook(book) : startLogin()}>{isAuthenticated ? "用點數兌換" : "登入兌換"}<ArrowRight size={13} /></button></div></div></article>)}</div> : <div className="empty-state"><BookOpen size={25} /><strong>{catalog.data?.length ? "沒有符合條件的書籍" : "共用書架目前還沒有書"}</strong><span>{catalog.data?.length ? "請調整分類或搜尋條件。" : "服務點核實收書後，書籍會立即出現在這裡。舊體驗樣書不會自動變成實際庫存。"}</span>{(search || category !== null) && <button onClick={() => { setSearch(""); setCategory(null); }}>清除搜尋條件</button>}{canManagePoints && !catalog.data?.length && <button onClick={() => switchView("deposit")}>登記已核實收書</button>}</div>}
        </section>
      </>}

      {view === "deposit" && <section className="inner-page deposit-page"><div className="inner-heading"><div><div className="eyebrow section-eyebrow"><span className="eyebrow-line" /> SERVICE POINT INTAKE</div><h1>收書核實，<em>同步入帳。</em></h1><p>由服務點工作人員確認書況與會員後登記。</p></div><span className="demo-only-tag"><ShieldCheck size={13} /> 共用資料庫</span></div>
        {isAuthenticated && canManagePoints ? <div className="deposit-layout connected-deposit-layout"><ServiceIntakeForm onNotify={notify} /><aside className="deposit-aside"><div className="service-point-card"><span className="service-point-icon"><Library size={19} /></span><span className="aside-label">VERIFIED INTAKE</span><h3>先驗收，<br />再由工作人員入帳。</h3><p>每本書限登記一次。書況決定存入點數；收書、點數入帳和上架採同一筆交易。</p><div className="service-location"><ShieldCheck size={14} /><span>操作者由已登入管理員身份記錄</span></div></div><div className="deposit-flow-mini"><span className="aside-label">POINTS</span><div><i>5</i><span><strong>輕微閱讀痕跡</strong><small>書本完整，可正常閱讀</small></span></div><div><i>10</i><span><strong>保存良好</strong><small>僅有輕微使用痕跡</small></span></div><div><i>15</i><span><strong>近全新</strong><small>外觀乾淨、書況完整</small></span></div></div></aside></div> : <div className="service-intake-notice"><span className="admin-panel-icon"><ShieldCheck size={18} /></span><div><strong>{isAuthenticated ? "需由授權服務點人員辦理" : "請到合作服務點辦理收書"}</strong><p>{isAuthenticated ? "會員不可自行給自己加點。服務點工作人員確認 ISBN 與書況後，會使用已授權帳號替您登記；點數和書籍會同時寫入共用帳本。" : "工作人員會先確認 ISBN 和書況，再將收書及點數存入您的伺服器會員帳本。請先登入以查看點數與兌換書籍。"}</p>{!isAuthenticated && <button className="button-primary" onClick={startLogin}>信箱登入 <ArrowRight size={14} /></button>}</div></div>}
      </section>}

      {view === "wallet" && <section className="inner-page wallet-page"><div className="inner-heading"><div><div className="eyebrow section-eyebrow"><span className="eyebrow-line" /> YOUR SERVER POINTS</div><h1>我的點數<span className="heading-period">.</span></h1><p>會員餘額、收書存點、兌換與人工調整共用同一伺服器帳本。</p></div><span className="demo-only-tag"><ShieldCheck size={13} /> 伺服器正式帳本</span></div>
        {!isAuthenticated ? <div className="service-intake-notice"><span className="admin-panel-icon points-panel-icon"><Coins size={18} /></span><div><strong>登入後查看會員餘額</strong><p>本機體驗點數不會轉成正式點數，也不會顯示在這份共用帳本。</p><button className="button-primary" onClick={startLogin}>信箱登入 <ArrowRight size={14} /></button></div></div> : wallet.isLoading ? <p className="admin-panel-empty">正在載入伺服器點數帳本…</p> : wallet.error ? <p className="admin-panel-error" role="alert">無法載入點數：{wallet.error.message}</p> : <>
          <div className="wallet-layout"><div className="wallet-main-card"><div className="wallet-card-top"><span className="wallet-icon-large"><Coins size={22} /></span><span className="wallet-label">目前可用點數</span><span className="wallet-dot" /></div><div className="wallet-total">{balance}<span>點</span></div><div className="wallet-card-bottom"><span>共用會員帳本 <i>·</i> 跨裝置同步</span><span><ShieldCheck size={14} /> 交易由伺服器核算</span></div><div className="wallet-card-pattern" /></div><div className="wallet-side-card"><div className="wallet-side-icon"><BookOpen size={18} /></div><span className="side-card-kicker">已完成交易</span><strong>{deposits}<small> / {redeems} 筆</small></strong><p>收書存點 / 兌換書籍</p><button onClick={() => switchView("browse")}>瀏覽共用書架 <ArrowRight size={14} /></button></div></div>
          <div className="ledger-heading"><div><span className="eyebrow section-eyebrow"><span className="eyebrow-line" /> RECENT ACTIVITY</span><h2>伺服器帳本</h2></div></div><div className="ledger-card">{wallet.data?.entries.length ? wallet.data.entries.map((entry) => <div className="ledger-row" key={entry.id}><span className={`ledger-icon ${entry.delta > 0 ? "credit" : ""}`}>{entry.delta > 0 ? <ArrowUpLeft size={17} /> : <ArrowDownLeft size={17} />}</span><div className="ledger-description"><strong>{entry.entryType === "intake" ? "服務點收書存點" : entry.entryType === "redemption" ? "兌換二手書" : "管理員點數調整"}</strong><span>{entry.reason}</span><small>操作人：{entry.actorName || entry.actorEmail || (entry.actorUserId === user?.id ? "本人" : entry.actorUserId ? `會員 ${entry.actorUserId}` : "系統")}</small></div><span className="ledger-date">{dateLabel(entry.createdAt)}</span><strong className={`ledger-amount ${entry.delta > 0 ? "positive" : "negative"}`}>{entry.delta > 0 ? "+" : ""}{entry.delta} <small>點</small></strong></div>) : <div className="ledger-empty"><span className="ledger-empty-icon"><Coins size={22} /></span><strong>目前還沒有正式點數交易</strong><p>在服務點完成收書，或兌換共用書架上的書籍後，記錄會顯示在這裡。</p><button className="button-primary" onClick={() => switchView("deposit")}>查看服務點流程 <ArrowRight size={14} /></button></div>}<div className="ledger-footnote"><CircleHelp size={14} /><span>伺服器交易與舊瀏覽器體驗錢包分開；人工調整、收書及兌換均記入此帳本。</span></div></div>
        </>}
      </section>}

      {view === "admin" && canManageAny && <section className="inner-page admin-page"><div className="inner-heading"><div><div className="eyebrow section-eyebrow"><span className="eyebrow-line" /> BOOKLOOP ADMINISTRATION</div><h1>管理工作台<span className="heading-period">.</span></h1><p>依伺服器授權管理共用書架、服務點收書、點數及管理員權限。</p></div><span className="demo-only-tag"><Settings2 size={13} /> 管理員介面</span></div>
        <AdminControls isSuperAdmin={access.data?.isSuperAdmin ?? false} canManagePoints={canManagePoints} canViewAllRecords={canViewAllRecords} onNotify={notify} />
        {canManageBooks && <BookshelfAdmin onNotify={notify} />}
      </section>}
    </main>

    <footer className="site-footer"><div className="footer-brand"><span className="brand-name">書轉站<span className="brand-period">.</span><small>舊書換點數，點數換舊書。</small></span></div><div className="footer-right"><span>書轉站 · 2026</span><span className="footer-divider" /><span>校園／圖書館閱讀循環提案</span></div></footer>
    <nav className="mobile-bottom-nav" aria-label="手機版導覽"><button className={view === "browse" ? "active" : ""} onClick={() => switchView("browse")}><Library size={19} /><span>共用書架</span></button><button className={view === "deposit" ? "active" : ""} onClick={() => switchView("deposit")}><ScanLine size={19} /><span>服務點收書</span></button><button className={view === "wallet" ? "active" : ""} onClick={() => switchView("wallet")}><Coins size={19} /><span>我的點數</span></button>{canManageAny && <button className={view === "admin" ? "active" : ""} onClick={() => switchView("admin")}><Settings2 size={19} /><span>管理工作台</span></button>}</nav>
    {selectedBook && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedBook(null); }}><section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="server-confirm-title"><button className="modal-close" onClick={() => setSelectedBook(null)} aria-label="關閉"><X size={19} /></button><div className="modal-emblem"><ArrowLeftRight size={21} /></div><div className="modal-kicker">SERVER BOOK EXCHANGE</div><h2 id="server-confirm-title">確認兌換這本書？</h2><p className="modal-book-title">《{selectedBook.title}》</p><p className="modal-book-author">{selectedBook.author || "作者資料待補"} · {selectedBook.condition}</p><div className="points-breakdown"><div><span>兌換前餘額</span><strong>{balance} <small>點</small></strong></div><span className="breakdown-minus">−</span><div><span>本次扣除</span><strong className="deduct-value">{selectedBook.points} <small>點</small></strong></div><div className="breakdown-divider" /><div className="after-balance"><span>兌換後餘額</span><strong>{Math.max(0, balance - selectedBook.points)} <small>點</small></strong></div></div>{wallet.isLoading ? <p className="modal-disclaimer">正在確認伺服器餘額…</p> : balance < selectedBook.points ? <div className="insufficient-note"><CircleHelp size={16} /><span>點數不足，還差 {selectedBook.points - balance} 點。請先到服務點完成收書入帳。</span></div> : <p className="modal-disclaimer"><ShieldCheck size={15} />確認後將由伺服器原子扣點並鎖定此書，更新跨裝置帳本。</p>}<div className="modal-actions"><button className="modal-cancel" onClick={() => setSelectedBook(null)}>再想一下</button><button className="modal-confirm" onClick={() => redeem.mutate({ bookId: selectedBook.id })} disabled={redeem.isPending || wallet.isLoading || balance < selectedBook.points}>{redeem.isPending ? "正在確認庫存與扣點…" : "確認兌換"}<ArrowRight size={15} /></button></div></section></div>}
    {toast && <div className="toast-message" role="status"><span className="toast-check"><Check size={15} /></span>{toast}<button onClick={() => setToast("")} aria-label="關閉通知"><X size={15} /></button></div>}
    {authLoading && !isAuthenticated && <div className="auth-loading-scrim" role="status">正在確認登入狀態…</div>}
  </div>;
}
