import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpLeft,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  Coins,
  Heart,
  Leaf,
  Library,
  MapPin,
  Menu,
  PackageCheck,
  Plus,
  RotateCcw,
  ScanLine,
  Search,
  Settings2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import { startLogin } from "@/const";
import { useAuth } from "@/_core/hooks/useAuth";
import { AdminControls } from "@/components/AdminControls";
import { ConnectedHome } from "@/components/ConnectedHome";
import { lookupBookByIsbn } from "@/lib/bookMetadata";
import { isValidBookTitle, prepareBookEdit, toggleHiddenBook, type BookEditOverride, type EditableBookFields } from "@/lib/bookShelfAdmin";
import { creditBookPoints, debitBookPoints, normalizeIsbn, pointsForCondition, type BookCondition } from "@shared/points";

type Book = {
  id: string;
  title: string;
  author: string;
  category: string;
  condition: BookCondition;
  points: number;
  area: string;
  owner: string;
  cover: number;
};
type Entry = { id: string; title: string; date: string; amount: number; bookTitle: string };
type DemoState = { points: number; redeemed: string[]; receivedIsbns: string[]; entries: Entry[]; communityBooks: Book[]; hiddenBookIds: string[]; bookEdits: Record<string, BookEditOverride> };
type View = "browse" | "wallet" | "deposit" | "admin";

const STORAGE_KEY = "book-turn-station.demo.v2";
const INITIAL_POINTS = 0;
const initialState: DemoState = { points: INITIAL_POINTS, redeemed: [], receivedIsbns: [], entries: [], communityBooks: [], hiddenBookIds: [], bookEdits: {} };
const starterBooks: Book[] = [
  { id: "b1", title: "山茶花文具店", author: "小川糸", category: "文學小說", condition: "近全新", points: 15, area: "台北・大安", owner: "小島", cover: 0 },
  { id: "b2", title: "也許你該找人聊聊", author: "洛莉．葛利布", category: "心理成長", condition: "保存良好", points: 10, area: "新北・板橋", owner: "Mia", cover: 1 },
  { id: "b3", title: "植物的性生活", author: "大衛．艾騰堡", category: "自然科普", condition: "保存良好", points: 10, area: "台中・西區", owner: "青苔", cover: 2 },
  { id: "b4", title: "深夜裡的圖書館", author: "麥特．海格", category: "文學小說", condition: "輕微閱讀痕跡", points: 5, area: "台北・中山", owner: "書友 77", cover: 3 },
  { id: "b5", title: "設計的心理學", author: "唐納．諾曼", category: "生活風格", condition: "近全新", points: 15, area: "高雄・鼓山", owner: "阿哲", cover: 4 },
  { id: "b6", title: "狐狸爸爸萬歲", author: "羅德．達爾", category: "親子童書", condition: "保存良好", points: 10, area: "新竹・東區", owner: "小樹", cover: 5 },
];
const categories = ["全部好書", "文學小說", "心理成長", "生活風格", "自然科普", "親子童書"];
const coverNames = ["春日\n來信", "慢慢\n長大", "綠色\n星球", "夜讀\n時光", "設計\n日常", "童年\n冒險"];

function readStoredDemoState(): DemoState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<DemoState>;
    return {
      points: Number.isInteger(value.points) && (value.points ?? -1) >= 0 ? value.points! : INITIAL_POINTS,
      redeemed: Array.isArray(value.redeemed) ? value.redeemed : [],
      receivedIsbns: Array.isArray(value.receivedIsbns) ? value.receivedIsbns : [],
      entries: Array.isArray(value.entries) ? value.entries : [],
      communityBooks: Array.isArray(value.communityBooks) ? value.communityBooks : [],
      hiddenBookIds: Array.isArray(value.hiddenBookIds) ? value.hiddenBookIds.filter((id): id is string => typeof id === "string") : [],
      bookEdits: value.bookEdits && typeof value.bookEdits === "object" && !Array.isArray(value.bookEdits) ? value.bookEdits as DemoState["bookEdits"] : {},
    };
  } catch { return null; }
}
function loadDemoState(): DemoState {
  return readStoredDemoState() ?? initialState;
}
function formatDate(iso: string) {
  return new Intl.DateTimeFormat("zh-TW", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
}
function BookCover({ book }: { book: Book }) {
  return <div className={`book-cover cover-${book.cover % 6}`} aria-label={`${book.title} 書封示意圖`}><span className="cover-mark">{book.category === "自然科普" ? <Leaf size={15} /> : <BookOpen size={15} />}</span><span className="cover-kicker">A BOOK TO PASS ALONG</span><span className="cover-title">{coverNames[book.cover % 6].split("\n").map((line) => <span key={line}>{line}</span>)}</span><span className="cover-rule" /><span className="cover-author">{book.author}</span><span className="cover-number">{String(book.cover + 1).padStart(2, "0")}</span></div>;
}
function Logo() {
  return <div className="brand-lockup" aria-label="書轉站"><span className="brand-mark"><BookOpen size={21} strokeWidth={1.9} /><i /></span><span className="brand-name">書轉站<span className="brand-period">.</span><small>讓好書繼續旅行</small></span></div>;
}
function BookCard({ book, redeemed, onRedeem, onSave, saved, hidden, managing, onToggleListing }: { book: Book; redeemed: boolean; onRedeem: (book: Book) => void; onSave: (id: string) => void; saved: boolean; hidden: boolean; managing: boolean; onToggleListing: (book: Book) => void }) {
  return <article className={`book-card ${redeemed ? "is-redeemed" : ""} ${hidden ? "is-delisted" : ""}`}>
    <div className="book-card-art"><BookCover book={book} /><button className={`save-book ${saved ? "saved" : ""}`} aria-label={saved ? "取消收藏" : "收藏書籍"} onClick={() => onSave(book.id)}><Heart size={16} fill={saved ? "currentColor" : "none"} /></button>{hidden && <span className="delisted-stamp">已下架</span>}{!hidden && redeemed && <span className="redeemed-stamp"><Check size={13} /> 已兌換</span>}</div>
    <div className="book-card-info"><div className="book-meta"><span>{book.category}</span><span className="meta-dot">·</span><span>{book.condition}</span></div><h3>{book.title}</h3><p className="book-author">{book.author || "作者資料待補"}</p><div className="book-owner"><span className="owner-avatar">{book.owner.slice(0, 1)}</span><span>{book.owner}</span><span className="owner-sep">·</span><MapPin size={12} /><span>{book.area}</span></div><div className="book-card-bottom"><div className="book-cost"><Coins size={16} /><strong>{book.points}</strong><span>點</span></div>{managing ? <button type="button" className={`listing-toggle-button ${hidden ? "is-hidden" : ""}`} onClick={() => onToggleListing(book)}>{hidden ? "重新上架" : "下架"}</button> : <button className="exchange-button" onClick={() => onRedeem(book)} disabled={redeemed}>{redeemed ? "已兌換" : "用點數兌換"}{!redeemed && <ArrowRight size={14} />}</button>}</div></div>
  </article>;
}

function LocalDemoHome() {
  const { user, isAuthenticated } = useAuth();
  // The local demo is intentionally isolated from the shared Supabase account and admin roles.
  const canManage = false;
  const canManagePoints = false;
  const canViewAllRecords = false;
  const canManageAny = canManage || canManagePoints || canViewAllRecords;
  const [demo, setDemo] = useState<DemoState>(loadDemoState);
  const [view, setView] = useState<View>("browse");
  const [category, setCategory] = useState("全部好書");
  const [search, setSearch] = useState("");
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [toast, setToast] = useState("");
  const [savedBooks, setSavedBooks] = useState<string[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [editFields, setEditFields] = useState<EditableBookFields | null>(null);
  const [barcode, setBarcode] = useState("");
  const [intakeTitle, setIntakeTitle] = useState("");
  const [intakeAuthor, setIntakeAuthor] = useState("");
  const [intakeCategory, setIntakeCategory] = useState("文學小說");
  const [intakeCondition, setIntakeCondition] = useState<BookCondition>("保存良好");
  const [barcodeError, setBarcodeError] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState("");
  const [scannerStream, setScannerStream] = useState<MediaStream | null>(null);
  const [metadataStatus, setMetadataStatus] = useState<"idle" | "searching" | "found" | "not-found">("idle");
  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerRequestIdRef = useRef(0);
  const lookupSequence = useRef(0);
  const titleManuallyEdited = useRef(false);
  const authorManuallyEdited = useRef(false);
  const categoryManuallyEdited = useRef(false);

  useEffect(() => { try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(demo)); } catch { /* browser storage may be unavailable */ } }, [demo]);
  useEffect(() => {
    const syncStoredState = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      setDemo(readStoredDemoState() ?? initialState);
    };
    window.addEventListener("storage", syncStoredState);
    return () => window.removeEventListener("storage", syncStoredState);
  }, []);
  useEffect(() => { if (view === "admin" && !canManageAny) setView("browse"); }, [view, canManageAny]);
  useEffect(() => { if (!toast) return; const timeout = window.setTimeout(() => setToast(""), 2800); return () => window.clearTimeout(timeout); }, [toast]);
  useEffect(() => () => { scannerRequestIdRef.current += 1; }, []);
  const lookupMetadata = useCallback(async (value: string) => {
    const isbn = normalizeIsbn(value);
    if (!/^(\d{13}|\d{9}[\dX])$/.test(isbn)) return;
    const requestId = ++lookupSequence.current;
    setMetadataStatus("searching");
    const metadata = await lookupBookByIsbn(isbn);
    if (requestId !== lookupSequence.current) return;
    if (!metadata) { setMetadataStatus("not-found"); return; }
    if (!titleManuallyEdited.current) setIntakeTitle(metadata.title);
    if (metadata.author && !authorManuallyEdited.current) setIntakeAuthor(metadata.author);
    if (metadata.category && !categoryManuallyEdited.current) setIntakeCategory(metadata.category);
    setMetadataStatus("found");
  }, []);
  useEffect(() => {
    const isbn = normalizeIsbn(barcode);
    if (!/^(\d{13}|\d{9}[\dX])$/.test(isbn)) return;
    const timeout = window.setTimeout(() => { void lookupMetadata(isbn); }, 450);
    return () => window.clearTimeout(timeout);
  }, [barcode, lookupMetadata]);
  useEffect(() => {
    if (!scannerOpen || !scannerStream || !videoRef.current) return;
    let cancelled = false;
    let controls: { stop: () => void } | null = null;
    const video = videoRef.current;
    video.srcObject = scannerStream;
    video.muted = true;
    video.playsInline = true;
    const startScanner = async () => {
      try {
        await video.play();
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (cancelled) return;
        const reader = new BrowserMultiFormatReader();
        const decodedControls = await reader.decodeFromVideoElement(video, (result, _error, activeControls) => {
          if (!result || cancelled) return;
          const scanned = normalizeIsbn(result.getText());
          if (!/^\d{13}$/.test(scanned)) { setScannerError("請對準書背的 ISBN-13 條碼；也可以關閉相機後手動輸入。"); return; }
          cancelled = true;
          activeControls.stop();
          scannerRequestIdRef.current += 1;
          setScannerStream(null);
          lookupSequence.current += 1;
          titleManuallyEdited.current = false;
          authorManuallyEdited.current = false;
          categoryManuallyEdited.current = false;
          setIntakeTitle("");
          setIntakeAuthor("");
          setIntakeCategory("文學小說");
          setBarcode(scanned);
          setBarcodeError("");
          setMetadataStatus("idle");
          setScannerOpen(false);
        });
        if (cancelled) { decodedControls.stop(); return; }
        controls = decodedControls;
      } catch (error: unknown) {
        if (cancelled) return;
        const name = error instanceof DOMException ? error.name : "";
        setScannerError(name === "NotAllowedError" || name === "SecurityError" ? "Safari 相機權限未開啟。請到 iPhone「設定 → Safari → 相機」允許本網站，並確認使用 HTTPS；也可手動輸入 ISBN。" : name === "NotReadableError" || name === "AbortError" ? "相機可能正被其他 App 使用。關閉其他相機 App 後再試，或手動輸入 ISBN。" : "相機影像無法播放。請使用最新版 iOS Safari、允許相機權限後重試，或手動輸入 ISBN。");
      }
    };
    void startScanner();
    return () => {
      cancelled = true;
      controls?.stop();
      scannerStream.getTracks().forEach((track) => track.stop());
      video.pause();
      video.srcObject = null;
    };
  }, [scannerOpen, scannerStream]);

  const closeScanner = () => {
    scannerRequestIdRef.current += 1;
    setScannerOpen(false);
    setScannerStream(null);
  };

  const openScanner = async () => {
    const requestId = scannerRequestIdRef.current + 1;
    scannerRequestIdRef.current = requestId;
    setScannerError("");
    setScannerOpen(true);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setScannerError("相機掃描需要 HTTPS 與支援 getUserMedia 的瀏覽器，請改用手動輸入 ISBN。");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (scannerRequestIdRef.current !== requestId) { stream.getTracks().forEach((track) => track.stop()); return; }
      setScannerStream(stream);
    } catch (error) {
      if (scannerRequestIdRef.current !== requestId) return;
      const name = error instanceof DOMException ? error.name : "";
      setScannerError(name === "NotAllowedError" || name === "SecurityError" ? "相機權限被拒絕。請到 iPhone「設定 → Safari → 相機」允許本網站，確認網址為 HTTPS 後再試，或手動輸入 ISBN。" : name === "NotFoundError" || name === "OverconstrainedError" ? "找不到可用的相機鏡頭；請手動輸入 ISBN。" : name === "NotReadableError" || name === "AbortError" ? "相機可能正被其他 App 使用，請關閉後重試或手動輸入 ISBN。" : "無法取得相機影像，請檢查 Safari 相機權限或手動輸入 ISBN。");
    }
  };
  const shelfBooks = useMemo(() => [...demo.communityBooks, ...starterBooks].map((book) => ({ ...book, ...demo.bookEdits[book.id] })), [demo.communityBooks, demo.bookEdits]);
  const filteredBooks = useMemo(() => shelfBooks.filter((book) => {
    if (demo.hiddenBookIds.includes(book.id)) return false;
    const matchesCategory = category === "全部好書" || book.category === category;
    const query = search.trim().toLocaleLowerCase();
    const matchesQuery = !query || [book.title, book.author, book.category, book.area].some((value) => value.toLocaleLowerCase().includes(query));
    return matchesCategory && matchesQuery;
  }), [category, search, shelfBooks, demo.hiddenBookIds]);
  const goTo = (next: View) => { setView(next); setMobileMenuOpen(false); window.scrollTo({ top: 0, behavior: "smooth" }); };

  const toggleBookListing = (book: Book) => {
    if (!canManage) return;
    const hidden = demo.hiddenBookIds.includes(book.id);
    if (!hidden && !window.confirm(`確定下架《${book.title}》？點數帳本與收書紀錄不會變動。`)) return;
    setDemo((current) => ({ ...current, hiddenBookIds: toggleHiddenBook(current.hiddenBookIds, book.id) }));
    setToast(hidden ? `已重新上架《${book.title}》。` : `已下架《${book.title}》，點數紀錄保留。`);
  };
  const startBookEdit = (book: Book) => {
    if (!canManage) return;
    setEditingBook(book);
    setEditFields({ title: book.title, author: book.author, category: book.category, condition: book.condition });
  };
  const saveBookEdit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || !editingBook || !editFields) return;
    const updates = prepareBookEdit(editFields);
    if (!isValidBookTitle(updates.title)) { setToast("書名不可只輸入空白，請填寫書名。"); return; }
    setDemo((current) => ({ ...current, bookEdits: { ...current.bookEdits, [editingBook.id]: updates } }));
    setEditingBook(null);
    setEditFields(null);
    setToast(`已更新《${updates.title}》；兌換點數依書況維持平衡。`);
  };
  const closeBookEditor = () => { setEditingBook(null); setEditFields(null); };

  const redeemBook = () => {
    if (!selectedBook) return;
    const latestState = readStoredDemoState() ?? demo;
    if (latestState.hiddenBookIds.includes(selectedBook.id)) {
      setSelectedBook(null);
      setToast(`《${selectedBook.title}》已下架，無法兌換。`);
      return;
    }
    const debit = debitBookPoints(demo.points, selectedBook.points, demo.redeemed.includes(selectedBook.id));
    if (!debit.ok) {
      setSelectedBook(null);
      setToast(debit.reason === "insufficient_points" ? "點數不足，請先到服務點存點。" : "這本書目前無法兌換。");
      return;
    }
    const entry: Entry = { id: `${Date.now()}-${selectedBook.id}`, title: "點數兌換書籍", date: new Date().toISOString(), amount: -selectedBook.points, bookTitle: selectedBook.title };
    setDemo((current) => ({ ...current, points: debit.balance, redeemed: [...current.redeemed, selectedBook.id], entries: [entry, ...current.entries] }));
    setSelectedBook(null); setToast(`已兌換《${selectedBook.title}》，扣除 ${selectedBook.points} 點。`);
  };
  const depositBook = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = intakeTitle.trim();
    if (!title) { setBarcodeError("請先填寫書名；收書成功後會自動上架。"); return; }
    const credit = creditBookPoints(demo.points, demo.receivedIsbns, barcode, intakeCondition);
    if (!credit.ok && credit.reason === "invalid_isbn") { setBarcodeError("請輸入 13 位 ISBN，或 10 位 ISBN 條碼。"); return; }
    if (!credit.ok && credit.reason === "duplicate_isbn") { setBarcodeError("這本書的條碼已存過點數，請確認是不是重複掃描。"); return; }
    if (!credit.ok) return;
    const code = credit.isbn;
    const newBook: Book = { id: `received-${code}`, title, author: intakeAuthor.trim() || "作者資料待補", category: intakeCategory, condition: intakeCondition, points: credit.points, area: "校園／圖書館", owner: "服務點", cover: demo.communityBooks.length % 6 };
    const entry: Entry = { id: `${Date.now()}-${code}`, title: `服務點收書存點・${intakeCondition}`, date: new Date().toISOString(), amount: credit.points, bookTitle: title };
    setDemo((current) => ({ ...current, points: credit.balance, receivedIsbns: [...current.receivedIsbns, code], entries: [entry, ...current.entries], communityBooks: [newBook, ...current.communityBooks] }));
    setBarcode(""); setIntakeTitle(""); setIntakeAuthor(""); setIntakeCategory("文學小說"); setBarcodeError(""); setView("browse"); setMobileMenuOpen(false); setToast(`收書完成，已存入 ${credit.points} 點，並上架《${title}》。`);
    window.setTimeout(() => document.getElementById("book-shelf")?.scrollIntoView({ behavior: "smooth" }), 120);
  };
  const resetDemo = () => {
    if (!window.confirm("要清除這台瀏覽器上的收書、兌換、書目修改及下架紀錄，並將體驗點數還原為 0 點嗎？")) return;
    setDemo(initialState); setToast("體驗資料已重設。");
  };
  const fillSampleBarcode = () => { lookupSequence.current += 1; titleManuallyEdited.current = false; authorManuallyEdited.current = false; categoryManuallyEdited.current = false; setIntakeTitle(""); setIntakeAuthor(""); setIntakeCategory("文學小說"); setBarcode(normalizeIsbn(`978626${String(Date.now()).slice(-7)}`)); setBarcodeError(""); setMetadataStatus("idle"); };
  const toggleSaved = (id: string) => setSavedBooks((items) => items.includes(id) ? items.filter((value) => value !== id) : [...items, id]);

  return <div className="site-shell">
    <div className="demo-ribbon"><Sparkles size={13} /> 本機體驗版 <span>點數只存在這台瀏覽器，不會跨裝置同步</span><button onClick={resetDemo}>重設體驗資料</button></div>
    <header className="site-header">
      <button className="mobile-menu-toggle" aria-label="開啟導覽" onClick={() => setMobileMenuOpen((open) => !open)}>{mobileMenuOpen ? <X size={21} /> : <Menu size={21} />}</button>
      <button className="brand-button" onClick={() => goTo("browse")}><Logo /></button>
      <nav className={`main-nav ${mobileMenuOpen ? "nav-open" : ""}`} aria-label="主要導覽">
        <button className={`nav-link ${view === "browse" ? "active" : ""}`} onClick={() => goTo("browse")}><Library size={16} /><span>兌換二手書</span></button>
        <button className={`nav-link ${view === "deposit" ? "active" : ""}`} onClick={() => goTo("deposit")}><ScanLine size={16} /><span>服務點存點</span></button>
        <button className={`nav-link ${view === "wallet" ? "active" : ""}`} onClick={() => goTo("wallet")}><Coins size={16} /><span>點數帳本</span><span className="nav-balance">{demo.points}</span></button>
        {canManageAny && <button className={`nav-link ${view === "admin" ? "active" : ""}`} onClick={() => goTo("admin")}><Settings2 size={16} /><span>管理介面</span></button>}
      </nav>
      <div className="header-actions"><button className="wallet-chip" onClick={() => goTo("wallet")}><span className="wallet-chip-icon"><Coins size={17} /></span><span><small>目前點數</small><strong>{demo.points}<i> 點</i></strong></span><ChevronDown size={14} /></button><button className="login-button" onClick={() => isAuthenticated ? setToast(`已登入：${user?.email || user?.name || "書友"}。點數仍是本機體驗資料。`) : startLogin()}><span className="login-avatar"><UserRound size={15} /></span><span>{isAuthenticated ? (user?.email || user?.name || "我的帳戶") : "信箱登入"}</span></button></div>
    </header>

    <main>
      {view === "browse" && <>
        <section className="hero-section"><div className="hero-copy"><div className="eyebrow"><span className="eyebrow-line" /> SECOND LIFE, NEW STORIES <span className="eyebrow-line" /></div><h1>舊書換點數，<br /><em>點數換新書。</em></h1><p className="hero-intro">帶一本讀完的書到校園或圖書館服務點。<br />掃描條碼存入點數，再挑一本好書帶回家。</p><div className="hero-ctas"><button className="button-primary" onClick={() => goTo("deposit")}>收書存點 <ScanLine size={16} /></button><button className="button-text" onClick={() => document.getElementById("book-shelf")?.scrollIntoView({ behavior: "smooth" })}>逛逛二手書 <ArrowRight size={16} /></button></div><div className="hero-note"><span className="avatar-stack"><i>書</i><i>友</i><i>好</i></span><span>讓好書流轉，讓閱讀不間斷</span><span className="note-sparkle">✳</span></div></div>
          <div className="hero-visual"><img src="/assets/book-stack.jpg" alt="等待下一位讀者的二手書" /><div className="photo-caption"><span>帶一本到服務點，讓故事繼續。</span><span className="caption-arrow"><ArrowRight size={15} /></span></div><div className="hero-counter"><span className="counter-icon"><BookOpen size={18} /></span><span><strong>依書況存入 5／10／15 點</strong><small>同級書收書與兌換點數相同</small></span></div></div><div className="hero-side-note">TAIWAN · BOOK CIRCULATION <span>EST. 2026</span></div>
        </section>
        <section className="how-strip" aria-label="書轉站服務流程"><div className="how-lead"><span className="how-number">01 / 04</span><span>讓閱讀繼續流轉</span></div><div className="how-step"><span className="step-icon"><PackageCheck size={16} /></span><span><strong>帶舊書到服務點</strong><small>校園／圖書館收書服務</small></span></div><ArrowRight className="how-arrow" size={15} /><div className="how-step"><span className="step-icon step-icon-cream"><ScanLine size={16} /></span><span><strong>掃描條碼存點</strong><small>依書況存入 5／10／15 點</small></span></div><ArrowRight className="how-arrow" size={15} /><div className="how-step"><span className="step-icon"><Smartphone size={16} /></span><span><strong>手機查詢餘額</strong><small>查看本機點數帳本</small></span></div><ArrowRight className="how-arrow" size={15} /><div className="how-step"><span className="step-icon step-icon-red"><ArrowLeftRight size={16} /></span><span><strong>兌換一本好書</strong><small>確認扣點後完成交換</small></span></div></section>
        <section className="book-section" id="book-shelf"><div className="section-heading"><div><div className="eyebrow section-eyebrow"><span className="eyebrow-line" /> THE BOOKSHELF</div><h2>下一本，<em>會是哪一本？</em></h2><p>用收書存下的點數，交換還沒讀過的故事。</p></div><div className="shelf-heading-actions">{canManage && <button className="manage-books-button" onClick={() => goTo("admin")}>管理書架 <Settings2 size={14} /></button>}<button className="see-all-button" onClick={() => { setCategory("全部好書"); setSearch(""); }}>探索全部好書 <ArrowRight size={15} /></button></div></div>
          <div className="book-controls"><div className="category-tabs" role="group" aria-label="書籍分類">{categories.map((item) => <button key={item} className={`category-tab ${category === item ? "selected" : ""}`} onClick={() => setCategory(item)}>{item}</button>)}</div><label className="search-box"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜尋書名、作者或地區" aria-label="搜尋書名、作者或地區" />{search && <button aria-label="清除搜尋" onClick={() => setSearch("")}><X size={14} /></button>}</label></div>
          <div className="shelf-caption"><span><strong>{filteredBooks.length}</strong> 本好書等你發現</span><span className="sort-note"><Sparkles size={13} /> 書友精選</span></div>
          {filteredBooks.length ? <div className="book-grid">{filteredBooks.map((book) => <BookCard key={book.id} book={book} redeemed={demo.redeemed.includes(book.id)} onRedeem={setSelectedBook} onSave={toggleSaved} saved={savedBooks.includes(book.id)} hidden={demo.hiddenBookIds.includes(book.id)} managing={false} onToggleListing={toggleBookListing} />)}</div> : <div className="empty-state"><Search size={25} /><strong>這裡還沒有找到這本書</strong><span>試試別的關鍵字或分類吧。</span><button onClick={() => { setSearch(""); setCategory("全部好書"); }}>清除搜尋條件</button></div>}
          <div className="shelf-footer"><span>收書累積點數，再把喜歡的書帶回家。</span><button onClick={() => goTo("deposit")}>去服務點存點 <ArrowRight size={14} /></button></div>
        </section><section className="closing-banner"><div className="closing-leaf"><Leaf size={25} /></div><div><span className="closing-kicker">A GOOD BOOK NEVER ENDS</span><h2>故事讀完了，<em>旅程還沒。</em></h2><p>把安靜在書架上的那一本，帶到附近服務點。</p></div><button onClick={() => goTo("deposit")}>收書存點 <ArrowRight size={16} /></button><span className="banner-watermark">書</span></section>
      </>}

      {view === "admin" && canManageAny && <section className="inner-page admin-page"><div className="inner-heading"><div><div className="eyebrow section-eyebrow"><span className="eyebrow-line" /> BOOKLOOP ADMINISTRATION</div><h1>管理工作台<span className="heading-period">.</span></h1><p>依授權範圍管理書籍、點數或管理員權限。</p></div><span className="demo-only-tag"><Settings2 size={13} /> 管理員介面</span></div>
        <AdminControls isSuperAdmin={false} canManagePoints={canManagePoints} canViewAllRecords={canViewAllRecords} onNotify={setToast} />
        {canManage && <><div className="admin-local-note"><CircleHelp size={16} /><span>書架書目與下架狀態仍是本機原型資料，不會跨裝置同步；伺服器權限已生效，但目前尚未接上共用書庫。</span></div>
        <div className="admin-summary"><span>全部 <strong>{shelfBooks.length}</strong> 本</span><span>上架 <strong>{shelfBooks.filter((book) => !demo.hiddenBookIds.includes(book.id)).length}</strong> 本</span><span>已下架 <strong>{demo.hiddenBookIds.filter((id) => shelfBooks.some((book) => book.id === id)).length}</strong> 本</span></div>
        <div className="admin-book-list">{shelfBooks.map((book) => { const hidden = demo.hiddenBookIds.includes(book.id); return <article className={`admin-book-row ${hidden ? "is-delisted" : ""}`} key={book.id}><div className="admin-book-art"><BookCover book={book} /></div><div className="admin-book-copy"><div className="admin-book-title"><h3>{book.title}</h3><span className={`admin-listing-status ${hidden ? "is-hidden" : ""}`}>{hidden ? "已下架" : "上架中"}</span></div><p>{book.author || "作者資料待補"} · {book.category}</p><small>{book.condition}・{book.points} 點・{book.area}</small></div><div className="admin-book-actions"><button type="button" className="admin-edit-button" onClick={() => startBookEdit(book)}>修改書目</button><button type="button" className={`admin-listing-button ${hidden ? "is-hidden" : ""}`} onClick={() => toggleBookListing(book)}>{hidden ? "重新上架" : "下架"}</button></div></article>; })}</div></>}
      </section>}

      {view === "deposit" && <section className="inner-page deposit-page"><div className="inner-heading"><div><div className="eyebrow section-eyebrow"><span className="eyebrow-line" /> BRING A BOOK · GET POINTS</div><h1>帶一本到站，<em>存入點數。</em></h1><p>服務人員確認書況、掃描 ISBN，依書況存入點數。</p></div><span className="demo-only-tag"><Sparkles size={13} /> 本機流程體驗</span></div>
        <div className="deposit-layout"><form className="deposit-form" onSubmit={depositBook}><div className="deposit-step-title"><span className="form-step">01</span><div><h2>收書存點</h2><p>選擇書況、掃描條碼，就能看到本次入帳點數。</p></div></div><label className="field-label">ISBN 條碼 <span>*</span><div className="barcode-input"><ScanLine size={18} /><input autoComplete="off" inputMode="numeric" maxLength={17} required value={barcode} onChange={(event) => { const nextBarcode = event.target.value; if (normalizeIsbn(nextBarcode) !== normalizeIsbn(barcode)) { setIntakeTitle(""); setIntakeAuthor(""); setIntakeCategory("文學小說"); } lookupSequence.current += 1; titleManuallyEdited.current = false; authorManuallyEdited.current = false; categoryManuallyEdited.current = false; setBarcode(nextBarcode); setBarcodeError(""); setMetadataStatus("idle"); }} placeholder="掃描或手動輸入 ISBN" /><button type="button" onClick={fillSampleBarcode}>示範碼</button><button type="button" className="camera-scan-button" aria-label="使用相機掃描 ISBN" onClick={() => void openScanner()}><Camera size={15} /><span>相機</span></button></div><small>使用相機掃描書背 ISBN，或以 USB／藍牙掃描器及手動輸入。</small><small className="metadata-status" aria-live="polite">{metadataStatus === "searching" ? "正在查詢 Google Books／Open Library 書目…" : metadataStatus === "found" ? "已帶入書目資料，可自行修正。" : metadataStatus === "not-found" ? "未找到書目資料，請手動填寫書名與作者。" : "輸入完整 ISBN 後會自動查詢書目資料。"}</small></label><label className="field-label">書況<select value={intakeCondition} onChange={(event) => setIntakeCondition(event.target.value as BookCondition)}><option value="輕微閱讀痕跡">輕微閱讀痕跡・5 點</option><option value="保存良好">保存良好・10 點</option><option value="近全新">近全新・15 點</option></select><small>同書況的收書與兌換點數相同，維持收支平衡。</small></label><details className="condition-guide"><summary>書況怎麼判定？</summary><ul><li><strong>5 點｜輕微閱讀痕跡：</strong>書本完整、可正常閱讀，但有較明顯翻閱或外觀痕跡。</li><li><strong>10 點｜保存良好：</strong>整體狀況良好，只有輕微使用痕跡，沒有明顯污漬或大量筆記。</li><li><strong>15 點｜近全新：</strong>幾乎看不出使用痕跡，書頁、封面和書脊完整乾淨。</li></ul><p><strong>不收：</strong>缺頁、嚴重破損、發霉、明顯水漬或異味。介於兩級時採較低級，並先讓交書者確認。</p></details><label className="field-label">書名 <span>*</span><input required maxLength={80} value={intakeTitle} onChange={(event) => { titleManuallyEdited.current = true; setIntakeTitle(event.target.value); }} placeholder="ISBN 查得後可修改書名" /></label><label className="field-label">作者（選填）<input maxLength={80} value={intakeAuthor} onChange={(event) => { authorManuallyEdited.current = true; setIntakeAuthor(event.target.value); }} placeholder="不知道可留空" /></label><label className="field-label">書籍分類<select value={intakeCategory} onChange={(event) => { categoryManuallyEdited.current = true; setIntakeCategory(event.target.value); }}>{categories.slice(1).map((item) => <option key={item} value={item}>{item}</option>)}</select></label><p className="listing-hint">書目由 Google Books 查詢，未命中時改查 Open Library；資料可手動修正。收書成功後，新書會自動出現在「瀏覽二手書」。</p>
          <div className="deposit-award"><span className="award-icon"><Coins size={20} /></span><span><strong>本次可存入</strong><small>{intakeCondition}</small></span><b>+{pointsForCondition(intakeCondition)}<small> 點</small></b></div>{barcodeError && <p className="barcode-error" role="alert"><CircleHelp size={15} />{barcodeError}</p>}<div className="form-demo-note"><CircleHelp size={15} /><span>這是流程原型，點數只存在目前瀏覽器；正式營運須由服務點人員核實收書。</span></div><button className="button-primary listing-submit" type="submit">確認收書・存入 {pointsForCondition(intakeCondition)} 點 <ArrowRight size={16} /></button>
        </form><aside className="deposit-aside"><div className="service-point-card"><span className="service-point-icon"><Library size={19} /></span><span className="aside-label">BOOK DROP-OFF</span><h3>校園／圖書館<br />書轉站服務點</h3><p>先將書交給服務人員確認，再掃描條碼入帳。</p><div className="service-location"><MapPin size={14} /><span>依合作單位公告的服務時間與地點</span></div></div><div className="deposit-flow-mini"><span className="aside-label">HOW IT WORKS</span><div><i>1</i><span><strong>帶書到櫃台</strong><small>服務人員確認書況</small></span></div><div><i>2</i><span><strong>掃描 ISBN 條碼</strong><small>依書況存入 5／10／15 點</small></span></div><div><i>3</i><span><strong>手機查看點數</strong><small>用同級點數兌換二手書</small></span></div></div></aside></div>
      </section>}

      {view === "wallet" && <section className="inner-page wallet-page"><div className="inner-heading"><div><div className="eyebrow section-eyebrow"><span className="eyebrow-line" /> YOUR POINTS LEDGER</div><h1>我的點數<span className="heading-period">.</span></h1><p>收書存入點數，再用點數兌換二手書。</p></div><span className="demo-only-tag"><Sparkles size={13} /> 本機體驗資料</span></div>
        <div className="wallet-layout"><div className="wallet-main-card"><div className="wallet-card-top"><span className="wallet-icon-large"><Coins size={22} /></span><span className="wallet-label">目前可用點數</span><span className="wallet-dot" /></div><div className="wallet-total">{demo.points}<span>點</span></div><div className="wallet-card-bottom"><span>體驗錢包 <i>·</i> 僅供網站操作示範</span><span><ShieldCheck size={14} /> 入帳與扣點均留有紀錄</span></div><div className="wallet-card-pattern" /></div><div className="wallet-side-card"><div className="wallet-side-icon"><BookOpen size={18} /></div><span className="side-card-kicker">收書／兌換</span><strong>{demo.receivedIsbns.length}<small> / {demo.redeemed.length} 本</small></strong><p>已收書存點 / 已兌換</p><button onClick={() => goTo("deposit")}>掃描條碼存點 <ArrowRight size={14} /></button></div></div>
        <div className="ledger-heading"><div><span className="eyebrow section-eyebrow"><span className="eyebrow-line" /> RECENT ACTIVITY</span><h2>點數帳本</h2></div><button className="reset-link" onClick={resetDemo}><RotateCcw size={14} />重設體驗</button></div><div className="ledger-card">{demo.entries.length ? demo.entries.map((entry) => <div className="ledger-row" key={entry.id}><span className={`ledger-icon ${entry.amount > 0 ? "credit" : ""}`}>{entry.amount > 0 ? <ArrowUpLeft size={17} /> : <ArrowDownLeft size={17} />}</span><div className="ledger-description"><strong>{entry.title}</strong><span>{entry.bookTitle}</span></div><span className="ledger-date"><Clock3 size={13} />{formatDate(entry.date)}</span><strong className={`ledger-amount ${entry.amount > 0 ? "positive" : "negative"}`}>{entry.amount > 0 ? "+" : ""}{entry.amount} <small>點</small></strong></div>) : <div className="ledger-empty"><span className="ledger-empty-icon"><ScanLine size={22} /></span><strong>還沒有點數紀錄</strong><p>帶一本到服務點掃描 ISBN，收書存點紀錄會出現在這裡。</p><button className="button-primary" onClick={() => goTo("deposit")}>前往收書存點 <ArrowRight size={15} /></button></div>}<div className="ledger-footnote"><CircleHelp size={14} /><span>體驗錢包只保存在目前瀏覽器，清除瀏覽器資料後會一併重設。</span></div></div>
      </section>}
    </main>
    {editingBook && editFields && canManage && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeBookEditor(); }}><section className="confirm-modal edit-book-modal" role="dialog" aria-modal="true" aria-labelledby="edit-book-title"><button className="modal-close" onClick={closeBookEditor} aria-label="關閉編輯"><X size={19} /></button><div className="modal-kicker">EDIT BOOK LISTING</div><h2 id="edit-book-title">修改書籍資料</h2><form className="admin-edit-form" onSubmit={saveBookEdit}><label className="field-label">書名<input required maxLength={80} value={editFields.title} onChange={(event) => setEditFields((current) => current ? { ...current, title: event.target.value } : current)} /></label><label className="field-label">作者（選填）<input maxLength={80} value={editFields.author} onChange={(event) => setEditFields((current) => current ? { ...current, author: event.target.value } : current)} /></label><label className="field-label">分類<select value={editFields.category} onChange={(event) => setEditFields((current) => current ? { ...current, category: event.target.value } : current)}>{categories.slice(1).map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label className="field-label">書況<select value={editFields.condition} onChange={(event) => setEditFields((current) => current ? { ...current, condition: event.target.value as BookCondition } : current)}><option value="輕微閱讀痕跡">輕微閱讀痕跡</option><option value="保存良好">保存良好</option><option value="近全新">近全新</option></select></label><p className="admin-edit-points">調整後書架兌換點數：<strong>{pointsForCondition(editFields.condition)} 點</strong>（與收書級距一致）</p><div className="modal-actions"><button type="button" className="modal-cancel" onClick={closeBookEditor}>取消</button><button type="submit" className="modal-confirm">儲存變更</button></div></form></section></div>}
    {scannerOpen && <div className="modal-backdrop scanner-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeScanner(); }}><section className="scanner-modal" role="dialog" aria-modal="true" aria-labelledby="scanner-title"><button className="modal-close" onClick={closeScanner} aria-label="關閉相機掃描"><X size={19} /></button><span className="modal-kicker">ISBN CAMERA SCAN</span><h2 id="scanner-title">掃描書背 ISBN</h2><p>將 ISBN-13 條碼放入畫面中央，辨識完成後會自動查詢書目。</p><div className="scanner-video-frame"><video ref={videoRef} muted playsInline aria-label="ISBN 條碼相機預覽" /><span className="scanner-guide" /></div>{scannerError ? <p className="scanner-error" role="alert">{scannerError}</p> : <p className="scanner-help">正在啟動相機，請允許瀏覽器使用相機。</p>}<button className="scanner-return" onClick={closeScanner}>返回手動輸入</button></section></div>}

    <footer className="site-footer"><div className="footer-brand"><Logo /><span>舊書換點數，點數換舊書。</span></div><div className="footer-right"><span>書轉站 · 2026</span><span className="footer-divider" /><span>校園／圖書館閱讀循環提案</span></div></footer>
    <nav className="mobile-bottom-nav" aria-label="手機版導覽"><button className={view === "browse" ? "active" : ""} onClick={() => goTo("browse")}><Library size={19} /><span>兌換書</span></button><button className={view === "deposit" ? "active" : ""} onClick={() => goTo("deposit")}><ScanLine size={19} /><span>收書存點</span></button><button className={view === "wallet" ? "active" : ""} onClick={() => goTo("wallet")}><Coins size={19} /><span>點數帳本</span></button></nav>
    {selectedBook && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedBook(null); }}><section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title"><button className="modal-close" onClick={() => setSelectedBook(null)} aria-label="關閉"><X size={19} /></button><div className="modal-emblem"><ArrowLeftRight size={21} /></div><div className="modal-kicker">BOOK EXCHANGE</div><h2 id="confirm-title">確認兌換這本書？</h2><p className="modal-book-title">《{selectedBook.title}》</p><p className="modal-book-author">{selectedBook.author} · {selectedBook.condition}</p><div className="points-breakdown"><div><span>兌換前餘額</span><strong>{demo.points} <small>點</small></strong></div><span className="breakdown-minus">−</span><div><span>本次扣除</span><strong className="deduct-value">{selectedBook.points} <small>點</small></strong></div><div className="breakdown-divider" /><div className="after-balance"><span>兌換後餘額</span><strong>{Math.max(0, demo.points - selectedBook.points)} <small>點</small></strong></div></div>{demo.points < selectedBook.points ? <div className="insufficient-note"><CircleHelp size={16} /><span>點數不足，還差 {selectedBook.points - demo.points} 點。先到「服務點存點」掃描示範 ISBN；收書可依書況存入 5／10／15 點。</span></div> : <p className="modal-disclaimer"><ShieldCheck size={15} />確認後會立即從體驗錢包扣除，並寫入本機帳本。</p>}<div className="modal-actions"><button className="modal-cancel" onClick={() => setSelectedBook(null)}>再想一下</button><button className="modal-confirm" onClick={redeemBook} disabled={demo.points < selectedBook.points}>確認扣點 <ArrowRight size={15} /></button></div></section></div>}
    {toast && <div className="toast-message" role="status"><span className="toast-check"><Check size={15} /></span>{toast}<button onClick={() => setToast("")} aria-label="關閉通知"><X size={15} /></button></div>}
  </div>;
}

export default function Home() {
  const { loading, isAuthenticated } = useAuth();
  if (loading) return <div className="auth-loading-screen" role="status">正在確認登入狀態…</div>;
  return isAuthenticated ? <ConnectedHome /> : <LocalDemoHome />;
}
