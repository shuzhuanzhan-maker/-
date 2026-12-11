import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Camera, Coins, ScanLine, Search, ShieldCheck, X } from "lucide-react";
import { intakeBook, listBookCategories, listPointAccounts, uploadBookCover } from "@/lib/supabaseApi";
import { filterMembersByQuery } from "@/lib/memberSearch";
import { compressImageTo400KB } from "@/lib/imageCompression";
import { lookupBookByIsbn } from "@/lib/bookMetadata";
import { normalizeIsbn13, pointsForCondition, type BookCondition } from "@shared/points";
import { BookCoverScanner } from "./BookCoverScanner";

export function ServiceIntakeForm({ onNotify }: { onNotify: (message: string) => void }) {
  const queryClient = useQueryClient();
  const accounts = useQuery({ queryKey: ["admin", "point-accounts"], queryFn: listPointAccounts });
  const categoriesQuery = useQuery({ queryKey: ["book-categories"], queryFn: listBookCategories });
  const [memberId, setMemberId] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [isbn, setIsbn] = useState("");
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [manualCoverSelected, setManualCoverSelected] = useState(false);
  const [coverError, setCoverError] = useState("");
  const [coverUploading, setCoverUploading] = useState(false);
  const [category, setCategory] = useState("");
  const [condition, setCondition] = useState<BookCondition>("保存良好");
  const [lookupState, setLookupState] = useState<"idle" | "loading" | "found" | "missing">("idle");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [coverScannerOpen, setCoverScannerOpen] = useState(false);
  const [coverCameraStream, setCoverCameraStream] = useState<MediaStream | null>(null);
  const [coverCameraStarting, setCoverCameraStarting] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const filteredAccounts = useMemo(() => filterMembersByQuery(accounts.data ?? [], memberSearch, memberId || undefined), [accounts.data, memberId, memberSearch]);
  const cameraRequestIdRef = useRef(0);
  const coverCameraRequestIdRef = useRef(0);
  const coverUpload = useMutation({ mutationFn: uploadBookCover });
  const intake = useMutation({
    mutationFn: intakeBook,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["books", "catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["books", "managed"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "point-accounts"] });
      void queryClient.invalidateQueries({ queryKey: ["points", "me"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "records"] });
      setIsbn(""); setTitle(""); setAuthor(""); setCoverUrl(""); setManualCoverSelected(false); setCoverError(""); setCategory(categoriesQuery.data?.[0] ?? ""); setCondition("保存良好"); setLookupState("idle");
      onNotify(`收書完成：已上架《${title}》，為會員存入 ${result.points} 點，餘額 ${result.balance} 點。`);
    },
    onError: (error) => onNotify(error.message),
  });

  useEffect(() => {
    if (!memberId && accounts.data?.length) setMemberId(String(accounts.data[0].id));
  }, [memberId, accounts.data]);

  useEffect(() => {
    if (categoriesQuery.data?.length && !categoriesQuery.data.includes(category)) setCategory(categoriesQuery.data[0]);
  }, [categoriesQuery.data, category]);

  useEffect(() => () => {
    cameraRequestIdRef.current += 1;
    coverCameraRequestIdRef.current += 1;
  }, []);

  useEffect(() => {
    const code = normalizeIsbn13(isbn);
    if (!code) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLookupState("loading");
      const metadata = await lookupBookByIsbn(code);
      if (cancelled) return;
      if (metadata) {
        setTitle((value) => value || metadata.title);
        setAuthor((value) => value || metadata.author || "");
        setCategory((value) => (!value || !categoriesQuery.data?.includes(value)) && metadata.category && categoriesQuery.data?.includes(metadata.category) ? metadata.category : value);
        if (!manualCoverSelected) setCoverUrl(metadata.coverUrl ?? "");
        setLookupState("found");
      } else setLookupState("missing");
    }, 400);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [isbn, manualCoverSelected, categoriesQuery.data]);

  useEffect(() => {
    if (!cameraOpen || !cameraStream || !videoRef.current) return;
    let cancelled = false;
    let controls: { stop: () => void } | null = null;
    const video = videoRef.current;
    video.srcObject = cameraStream;
    video.muted = true;
    video.playsInline = true;
    const start = async () => {
      try {
        await video.play();
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (cancelled) return;
        const reader = new BrowserMultiFormatReader();
        const decodedControls = await reader.decodeFromVideoElement(video, (result, _error, active) => {
          if (!result || cancelled) return;
          const value = normalizeIsbn13(result.getText());
          if (!value) { setCameraError("請掃描有效的 ISBN-13 條碼，或手動輸入有效 ISBN-10／13。"); return; }
          setIsbn(value); cameraRequestIdRef.current += 1; setCoverUrl(""); setManualCoverSelected(false); setCoverError(""); setCameraOpen(false); setCameraStream(null); active.stop(); controls = null;
        });
        if (cancelled) { decodedControls.stop(); return; }
        controls = decodedControls;
      } catch (error) {
        if (cancelled) return;
        const name = error instanceof DOMException ? error.name : "";
        setCameraError(name === "NotAllowedError" || name === "SecurityError"
          ? "Safari 尚未獲得相機權限。請在 iPhone「設定 → Safari → 相機」允許本網站，確認使用 HTTPS 後重新開啟；也可手動輸入 ISBN。"
          : name === "NotReadableError" || name === "AbortError"
            ? "相機可能正被其他 App 使用。請關閉其他相機 App 後重試，或手動輸入 ISBN。"
            : "相機影片無法播放。請使用最新版 iOS Safari、允許相機權限後重試；也可手動輸入 ISBN。");
      }
    };
    void start();
    return () => {
      cancelled = true;
      controls?.stop();
      cameraStream.getTracks().forEach((track) => track.stop());
      video.pause();
      video.srcObject = null;
    };
  }, [cameraOpen, cameraStream]);

  const closeCamera = () => {
    cameraRequestIdRef.current += 1;
    setCameraOpen(false);
    setCameraStream(null);
  };

  const startCoverScanner = async () => {
    const requestId = coverCameraRequestIdRef.current + 1;
    coverCameraRequestIdRef.current = requestId;
    setCoverError("");
    setCoverCameraStarting(true);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCoverError("封面相機掃描需要 HTTPS 與支援相機的瀏覽器；也可改用選擇照片。");
      setCoverCameraStarting(false);
      return;
    }
    try {
      // Request the camera directly in the tap handler for iOS Safari compatibility.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (coverCameraRequestIdRef.current !== requestId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      setCoverCameraStream(stream);
      setCoverScannerOpen(true);
    } catch (error) {
      if (coverCameraRequestIdRef.current !== requestId) return;
      const name = error instanceof DOMException ? error.name : "";
      setCoverError(name === "NotAllowedError" || name === "SecurityError"
        ? "相機權限未開啟。請允許 Safari 使用相機、確認網址為 HTTPS 後重試；也可選擇照片。"
        : name === "NotFoundError" || name === "OverconstrainedError"
          ? "找不到可用相機，請改用選擇照片。"
          : name === "NotReadableError" || name === "AbortError"
            ? "相機可能正被其他 App 使用。請關閉其他相機 App 後重試，或選擇照片。"
            : "無法取得相機畫面，請確認 Safari 相機權限，或改用選擇照片。");
    } finally {
      if (coverCameraRequestIdRef.current === requestId) setCoverCameraStarting(false);
    }
  };

  const closeCoverScanner = () => {
    coverCameraRequestIdRef.current += 1;
    coverCameraStream?.getTracks().forEach((track) => track.stop());
    setCoverCameraStream(null);
    setCoverScannerOpen(false);
  };

  const startCamera = async () => {
    const requestId = cameraRequestIdRef.current + 1;
    cameraRequestIdRef.current = requestId;
    setCameraError("");
    setCameraOpen(true);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("相機掃描需要 HTTPS 與支援 getUserMedia 的瀏覽器。請使用 iOS Safari 開啟安全網址，或手動輸入 ISBN。");
      return;
    }
    try {
      // Request the camera directly from the tap handler; iOS Safari can reject
      // permission requests started later from an effect after a dynamic import.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      if (cameraRequestIdRef.current !== requestId) { stream.getTracks().forEach((track) => track.stop()); return; }
      setCameraStream(stream);
    } catch (error) {
      if (cameraRequestIdRef.current !== requestId) return;
      const name = error instanceof DOMException ? error.name : "";
      setCameraError(name === "NotAllowedError" || name === "SecurityError"
        ? "相機權限被拒絕。請到 iPhone「設定 → Safari → 相機」允許本網站，確認網址為 HTTPS 後再試。"
        : name === "NotFoundError" || name === "OverconstrainedError"
          ? "找不到可用的相機鏡頭；請手動輸入 ISBN。"
          : name === "NotReadableError" || name === "AbortError"
            ? "相機可能正被其他 App 使用。關閉其他相機 App 後再試，或手動輸入 ISBN。"
            : "無法取得相機影像。請確認 Safari 相機權限、關閉其他相機 App，或手動輸入 ISBN。");
    }
  };

  const uploadCoverFile = async (file: File) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setCoverError("請選擇 JPEG、PNG 或 WebP 圖片。");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setCoverError("原始封面照片不可超過 20 MB。");
      return;
    }
    setCoverError("");
    setCoverUploading(true);
    try {
      const compressed = await compressImageTo400KB(file);
      const uploaded = await coverUpload.mutateAsync(compressed);
      setCoverUrl(uploaded.coverUrl);
      setManualCoverSelected(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setCoverError(/^(load failed|failed to fetch|networkerror)$/i.test(message)
        ? "封面上傳連線失敗，請檢查網路後重試；也可以重新選擇照片。"
        : message || "封面上傳失敗，請稍後重試。");
    } finally {
      setCoverUploading(false);
    }
  };

  const handleCoverFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (file) void uploadCoverFile(file);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = normalizeIsbn13(isbn);
    if (!code) { onNotify("請輸入有效的 ISBN-10 或 ISBN-13（含正確檢查碼）。"); return; }
    if (!memberId) { onNotify("請先選擇收書會員。"); return; }
    if (!category) { onNotify("請先設定並選擇一個有效分類。"); return; }
    intake.mutate({ memberId, isbn: code, title: title.trim(), author: author.trim(), category, condition, coverUrl: coverUrl || null });
  };

  return <section className="admin-panel service-intake-panel">
    <div className="admin-panel-heading"><span className="admin-panel-icon points-panel-icon"><ScanLine size={17} /></span><div><h2>服務點核實收書</h2><p>僅限點數管理員登記已實際驗收的書籍；成功後會員入帳、書籍上架及流水同時提交。</p></div></div>
    <form className="service-intake-form" onSubmit={submit}>
      <label className="admin-account-search"><span>搜尋會員</span><div className="admin-search-box"><Search size={15} /><input value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="姓名、信箱或會員 ID" aria-label="搜尋收書會員" />{memberSearch && <button type="button" aria-label="清除會員搜尋" onClick={() => setMemberSearch("")}><X size={13} /></button>}</div></label>
      <label className="field-label">收書會員<select required value={memberId} onChange={(event) => setMemberId(event.target.value)} disabled={accounts.isLoading || intake.isPending}>
        <option value="" disabled>{accounts.data?.length ? "選擇會員" : accounts.isLoading ? "載入會員中…" : "尚無已登入會員"}</option>
        {filteredAccounts.map((account) => <option key={account.id} value={account.id}>{account.name || account.email || `會員 ${account.id}`}（餘額 {account.balance} 點）</option>)}
      </select></label>
      <label className="field-label">ISBN-13 <span>*</span><div className="barcode-input"><ScanLine size={17} /><input autoComplete="off" inputMode="numeric" maxLength={17} required value={isbn} onChange={(event) => { setIsbn(event.target.value); setManualCoverSelected(false); setCoverUrl(""); setCoverError(""); }} placeholder="掃描或輸入 13 位 ISBN" /><button type="button" className="camera-scan-button" onClick={() => void startCamera()} aria-label="掃描 ISBN"><Camera size={15} /><span>相機</span></button></div><small aria-live="polite">{lookupState === "loading" ? "查詢書目中…" : lookupState === "found" ? "已帶入書目，可再核對修正。" : lookupState === "missing" ? "找不到書目，請由工作人員手動輸入。" : "全站 ISBN 唯一；重複登記會被伺服器拒絕。"}</small></label>
      <div className="service-intake-fields">
        <label className="field-label">書名 <span>*</span><input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="請核對實際書名" /></label>
        <label className="field-label">作者（選填）<input maxLength={160} value={author} onChange={(event) => setAuthor(event.target.value)} placeholder="作者資料待補可留空" /></label>
        <label className="field-label">分類<select required value={category} onChange={(event) => setCategory(event.target.value)} disabled={categoriesQuery.isLoading || !categoriesQuery.data?.length}><option value="" disabled>{categoriesQuery.isLoading ? "載入分類中…" : categoriesQuery.data?.length ? "選擇分類" : "目前沒有可用分類"}</option>{categoriesQuery.data?.map((item) => <option key={item} value={item}>{item}</option>)}</select>{categoriesQuery.error && <small className="admin-panel-error">分類載入失敗：{categoriesQuery.error.message}</small>}</label>
        <label className="field-label">工作人員確認書況<select value={condition} onChange={(event) => setCondition(event.target.value as BookCondition)}><option value="輕微閱讀痕跡">輕微閱讀痕跡・5 點</option><option value="保存良好">保存良好・10 點</option><option value="近全新">近全新・15 點</option></select></label>
      </div>
      <div className="intake-cover-control">
        {coverUrl ? <img className="intake-cover-preview" src={coverUrl} alt="書籍封面預覽" /> : <div className="intake-cover-placeholder"><Camera size={19} /><span>尚無封面</span></div>}
        <div className="intake-cover-actions"><strong>書籍封面</strong><small>ISBN 有書目封面時會自動帶入；也可掃描實物封面或選擇照片（JPEG／PNG／WebP，原圖最多 20 MB，上傳前壓縮至 400 KB 內）。</small><div className="intake-cover-buttons"><button type="button" className="intake-cover-scan" onClick={() => void startCoverScanner()} disabled={coverUploading || intake.isPending || coverCameraStarting}><ScanLine size={14} />{coverCameraStarting ? "正在啟動相機…" : "相機掃描封面"}</button><label className="intake-cover-pick">{coverUploading ? "正在上傳封面…" : "選擇照片"}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleCoverFile} disabled={coverUploading || intake.isPending} /></label></div>{coverUrl && <button type="button" className="intake-cover-remove" onClick={() => { setCoverUrl(""); setManualCoverSelected(true); }}>移除封面</button>}{coverError && <small className="intake-cover-error" role="alert">{coverError}</small>}</div>
      </div>
      <div className="service-intake-award"><Coins size={18} /><span>本站會依書況固定級距入帳</span><strong>+{pointsForCondition(condition)} 點</strong></div>
      {accounts.error && <p className="admin-panel-error" role="alert">無法載入會員：{accounts.error.message}</p>}
      <button className="admin-adjust-submit" type="submit" disabled={intake.isPending || coverUploading || !memberId || !category}>{coverUploading ? "正在上傳封面…" : intake.isPending ? "正在原子入帳與上架…" : "核實收書、存點並上架"}<ArrowRight size={15} /></button>
    </form>
    {cameraOpen && <div className="modal-backdrop scanner-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCamera(); }}><section className="scanner-modal" role="dialog" aria-modal="true" aria-labelledby="service-scanner-title"><button className="modal-close" onClick={closeCamera} aria-label="關閉相機"><span>×</span></button><span className="modal-kicker">ISBN CAMERA SCAN</span><h2 id="service-scanner-title">掃描書背 ISBN</h2><p>將 ISBN-13 條碼放入畫面中央；相機啟動後會自動辨識。</p><div className="scanner-video-frame"><video ref={videoRef} autoPlay muted playsInline aria-label="ISBN 相機影像" /></div>{cameraError ? <p className="scanner-error" role="alert">{cameraError}</p> : <p className="scanner-help" aria-live="polite">正在啟動相機，請允許瀏覽器使用相機。</p>}<button type="button" className="scanner-return" onClick={closeCamera}>返回表單</button></section></div>}
    {coverScannerOpen && coverCameraStream && <BookCoverScanner stream={coverCameraStream} onClose={closeCoverScanner} onUsePhoto={(file) => { closeCoverScanner(); void uploadCoverFile(file); }} />}
    <p className="service-intake-footnote"><ShieldCheck size={14} /> 入帳理由會自動記錄書名、ISBN、核驗人與時間；ISBN 重複、輸入無效或交易失敗時不會部分入帳。</p>
  </section>;
}
