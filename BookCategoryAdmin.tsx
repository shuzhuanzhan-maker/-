import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Pencil, Plus, RotateCcw, Tags, X } from "lucide-react";
import {
  listManagedBookCategories,
  saveBookCategory,
  setBookCategoryActive,
  type BookCategory,
} from "@/lib/supabaseApi";

export function BookCategoryAdmin({ onNotify }: { onNotify: (message: string) => void }) {
  const queryClient = useQueryClient();
  const categories = useQuery({ queryKey: ["book-categories", "managed"], queryFn: listManagedBookCategories });
  const [newName, setNewName] = useState("");
  const [editingName, setEditingName] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["book-categories"] }),
      queryClient.invalidateQueries({ queryKey: ["books", "catalog"] }),
      queryClient.invalidateQueries({ queryKey: ["books", "managed"] }),
      queryClient.invalidateQueries({ queryKey: ["book-categories", "managed"] }),
    ]);
  };
  const save = useMutation({
    mutationFn: saveBookCategory,
    onSuccess: async (_result, input) => {
      await refresh();
      setNewName("");
      setEditingName(null);
      onNotify(input.oldName ? "分類已更新，既有書目分類也已同步。" : "新分類已新增。共有書架和收書表單已同步更新。");
    },
    onError: (error) => onNotify(error.message),
  });
  const toggle = useMutation({
    mutationFn: setBookCategoryActive,
    onSuccess: async (_result, input) => {
      await refresh();
      onNotify(input.active ? "分類已重新啟用。" : "分類已停用，既有書目和交易紀錄會保留。");
    },
    onError: (error) => onNotify(error.message),
  });

  const addCategory = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;
    save.mutate({ name });
  };

  const saveEdit = (category: BookCategory, event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = editValue.trim();
    if (!name) return;
    save.mutate({ name, oldName: category.name });
  };

  return <section className="admin-panel category-admin-panel">
    <div className="admin-panel-heading"><span className="admin-panel-icon"><Tags size={17} /></span><div><h2>共用書架分類</h2><p>新增分類或修改名稱；改名會同步更新既有書目。停用不會刪除書籍或交易紀錄。</p></div></div>
    <form className="category-add-form" onSubmit={addCategory}>
      <label className="field-label">新增分類<input value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={80} placeholder="輸入新分類名稱" required /></label>
      <button type="submit" className="category-action-button" disabled={save.isPending || !newName.trim()}><Plus size={14} />新增分類</button>
    </form>
    {categories.isLoading ? <p className="admin-panel-empty">正在載入分類…</p> : categories.error ? <p className="admin-panel-error" role="alert">無法載入分類：{categories.error.message}</p> : categories.data?.length ? <div className="category-admin-list">
      {categories.data.map((category) => <article className={`category-admin-row ${category.active ? "" : "is-inactive"}`} key={category.name}>
        {editingName === category.name ? <form className="category-inline-edit" onSubmit={(event) => saveEdit(category, event)}>
          <label className="sr-only" htmlFor={`edit-category-${category.sortOrder}`}>修改「{category.name}」名稱</label>
          <input id={`edit-category-${category.sortOrder}`} autoFocus maxLength={80} value={editValue} onChange={(event) => setEditValue(event.target.value)} required />
          <button type="submit" aria-label="儲存分類名稱" disabled={save.isPending || !editValue.trim()}><Check size={15} /></button>
          <button type="button" aria-label="取消修改" onClick={() => setEditingName(null)}><X size={15} /></button>
        </form> : <>
          <div className="category-admin-name"><strong>{category.name}</strong><span>{category.active ? "使用中" : "已停用"}</span></div>
          <div className="category-admin-actions">
            <button type="button" className="admin-edit-button" onClick={() => { setEditingName(category.name); setEditValue(category.name); }}><Pencil size={13} />改名</button>
            <button type="button" className={`admin-listing-button ${category.active ? "" : "is-hidden"}`} disabled={toggle.isPending} onClick={() => toggle.mutate({ name: category.name, active: !category.active })}>
              {category.active ? "停用" : <><RotateCcw size={13} />重新啟用</>}
            </button>
          </div>
        </>}
      </article>)}
    </div> : <p className="admin-panel-empty">目前沒有分類。</p>}
  </section>;
}
