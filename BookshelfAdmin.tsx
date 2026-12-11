import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Pencil, RotateCcw } from "lucide-react";
import { BookCategoryAdmin } from "@/components/BookCategoryAdmin";
import { listBookCategories, listManagedBooks, setManagedBookListing, updateManagedBook } from "@/lib/supabaseApi";
import type { BookCondition } from "@shared/points";

export function BookshelfAdmin({ onNotify }: { onNotify: (message: string) => void }) {
  const queryClient = useQueryClient();
  const books = useQuery({ queryKey: ["books", "managed"], queryFn: listManagedBooks });
  const categories = useQuery({ queryKey: ["book-categories"], queryFn: listBookCategories });
  const [editing, setEditing] = useState<NonNullable<typeof books.data>[number] | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [category, setCategory] = useState("");
  const [condition, setCondition] = useState<BookCondition>("保存良好");

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["books", "managed"] });
    void queryClient.invalidateQueries({ queryKey: ["books", "catalog"] });
  };
  const update = useMutation({
    mutationFn: updateManagedBook,
    onSuccess: (result) => { invalidate(); setEditing(null); onNotify(`書目已更新；兌換點數依書況同步為 ${result.points} 點。`); },
    onError: (error) => onNotify(error.message),
  });
  const setListing = useMutation({
    mutationFn: setManagedBookListing,
    onSuccess: (status) => { invalidate(); onNotify(status === "available" ? "書籍已重新上架。" : "書籍已下架；點數流水保留。"); },
    onError: (error) => onNotify(error.message),
  });

  const startEdit = (book: NonNullable<typeof books.data>[number]) => {
    setEditing(book); setTitle(book.title); setAuthor(book.author); setCategory(book.category); setCondition(book.condition);
  };
  const saveEdit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editing) return;
    update.mutate({ bookId: editing.id, title: title.trim(), author: author.trim(), category, condition });
  };

  return <section className="server-book-admin">
    <BookCategoryAdmin onNotify={onNotify} />
    <div className="admin-panel-heading"><span className="admin-panel-icon"><BookOpen size={17} /></span><div><h2>共用書架管理</h2><p>庫存資料來自伺服器；已兌換書籍保留紀錄，不能重新上架。</p></div></div>
    {books.isLoading ? <p className="admin-panel-empty">正在載入共用書架…</p> : books.error ? <p className="admin-panel-error" role="alert">無法載入書架：{books.error.message}</p> : <>
      <div className="admin-summary"><span>全部 <strong>{books.data?.length ?? 0}</strong> 本</span><span>上架 <strong>{books.data?.filter((book) => book.status === "available").length ?? 0}</strong> 本</span><span>已兌換 <strong>{books.data?.filter((book) => book.status === "redeemed").length ?? 0}</strong> 本</span></div>
      {books.data?.length ? <div className="admin-book-list">{books.data.map((book) => <article className={`admin-book-row ${book.status !== "available" ? "is-delisted" : ""}`} key={book.id}>
        <div className="server-book-mark"><BookOpen size={17} /></div><div className="admin-book-copy"><div className="admin-book-title"><h3>{book.title}</h3><span className={`admin-listing-status ${book.status !== "available" ? "is-hidden" : ""}`}>{book.status === "available" ? "上架中" : book.status === "hidden" ? "已下架" : "已兌換"}</span></div><p>{book.author || "作者資料待補"} · {book.category}</p><small>{book.condition}・{book.points} 點・{book.area}・ISBN {book.isbn}</small></div>
        {book.status !== "redeemed" && <div className="admin-book-actions"><button type="button" className="admin-edit-button" onClick={() => startEdit(book)}><Pencil size={13} />修改</button><button type="button" className={`admin-listing-button ${book.status === "hidden" ? "is-hidden" : ""}`} disabled={setListing.isPending} onClick={() => setListing.mutate({ bookId: book.id, listed: book.status === "hidden" })}>{book.status === "hidden" ? <><RotateCcw size={13} />重新上架</> : "下架"}</button></div>}
      </article>)}</div> : <p className="admin-panel-empty">共用書架目前沒有已登記書籍。服務點核實收書後，新書會自動上架。</p>}
    </>}
    {editing && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditing(null); }}><section className="confirm-modal edit-book-modal" role="dialog" aria-modal="true" aria-labelledby="server-book-edit-title"><button type="button" className="modal-close" onClick={() => setEditing(null)} aria-label="關閉">×</button><span className="modal-kicker">EDIT SHARED LISTING</span><h2 id="server-book-edit-title">修改共用書目</h2><form className="admin-edit-form" onSubmit={saveEdit}><label className="field-label">書名<input required maxLength={160} value={title} onChange={(event) => setTitle(event.target.value)} /></label><label className="field-label">作者<input maxLength={160} value={author} onChange={(event) => setAuthor(event.target.value)} /></label><label className="field-label">分類<select value={category} onChange={(event) => setCategory(event.target.value)}>{(categories.data ?? []).map((item) => <option key={item} value={item}>{item}</option>)}{category && !categories.data?.includes(category) && <option value={category}>{category}（已停用）</option>}</select>{categories.error && <small className="admin-panel-error">分類載入失敗：{categories.error.message}</small>}</label><label className="field-label">書況<select value={condition} onChange={(event) => setCondition(event.target.value as BookCondition)}><option value="輕微閱讀痕跡">輕微閱讀痕跡・5 點</option><option value="保存良好">保存良好・10 點</option><option value="近全新">近全新・15 點</option></select></label><div className="admin-edit-points">換書點數依書況固定調整，不可自行輸入。</div><div className="modal-actions"><button type="button" className="modal-cancel" onClick={() => setEditing(null)}>取消</button><button type="submit" className="modal-confirm" disabled={update.isPending || !category}>{update.isPending ? "儲存中…" : "儲存變更"}</button></div></form></section></div>}
  </section>;
}
