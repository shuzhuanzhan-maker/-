import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Coins, History, KeyRound, Search, ShieldCheck, UserRound, X } from "lucide-react";
import { filterMembersByQuery } from "@/lib/memberSearch";
import {
  adjustMemberPoints,
  listAdminMembers,
  listAllRecords,
  listPointAccounts,
  listPointLedger,
  setMemberPermissions,
  type AdminMember,
} from "@/lib/supabaseApi";

type AdminControlsProps = {
  isSuperAdmin: boolean;
  canManagePoints: boolean;
  canViewAllRecords: boolean;
  onNotify: (message: string) => void;
};

function formatAdminDate(value: Date | string) {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat("zh-TW", {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(date);
}

export function AdminControls({ isSuperAdmin, canManagePoints, canViewAllRecords, onNotify }: AdminControlsProps) {
  const queryClient = useQueryClient();
  const membersQuery = useQuery({ queryKey: ["admin", "members"], queryFn: listAdminMembers, enabled: isSuperAdmin });
  const accountsQuery = useQuery({ queryKey: ["admin", "point-accounts"], queryFn: listPointAccounts, enabled: canManagePoints });
  const [recordsPage, setRecordsPage] = useState(0);
  const recordsQuery = useQuery({ queryKey: ["admin", "records", recordsPage], queryFn: () => listAllRecords(recordsPage), enabled: canViewAllRecords });
  const [memberSearch, setMemberSearch] = useState("");
  const [accountSearch, setAccountSearch] = useState("");
  const [targetUserId, setTargetUserId] = useState<string | null>(null);
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  const target = accountsQuery.data?.find((account) => account.id === targetUserId);
  const filteredMembers = useMemo(() => filterMembersByQuery(membersQuery.data ?? [], memberSearch), [membersQuery.data, memberSearch]);
  const filteredAccounts = useMemo(() => filterMembersByQuery(accountsQuery.data ?? [], accountSearch, targetUserId ?? undefined), [accountsQuery.data, accountSearch, targetUserId]);
  const ledgerQuery = useQuery({
    queryKey: ["admin", "ledger", targetUserId],
    queryFn: () => listPointLedger(targetUserId!),
    enabled: canManagePoints && targetUserId !== null,
  });

  useEffect(() => {
    if (targetUserId === null && accountsQuery.data?.length) setTargetUserId(accountsQuery.data[0].id);
  }, [targetUserId, accountsQuery.data]);

  const setPermissionsMutation = useMutation({
    mutationFn: setMemberPermissions,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "members"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "access"] }),
      ]);
      onNotify("管理權限已更新。");
    },
    onError: (error) => onNotify(error.message),
  });
  const adjustMutation = useMutation({
    mutationFn: adjustMemberPoints,
    onSuccess: async (result) => {
      setDelta("");
      setReason("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "point-accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "ledger", targetUserId] }),
        queryClient.invalidateQueries({ queryKey: ["points", "me"] }),
      ]);
      onNotify(`點數已調整 ${result.delta > 0 ? "+" : ""}${result.delta} 點；新餘額 ${result.balance} 點。`);
    },
    onError: (error) => onNotify(error.message),
  });

  const adjustPoints = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = Number(delta);
    if (targetUserId === null) { onNotify("請先選擇會員帳戶。"); return; }
    if (!Number.isSafeInteger(amount) || amount === 0) { onNotify("請輸入非零整數；正數加點、負數扣點。"); return; }
    if (!reason.trim()) { onNotify("請填寫點數調整原因。"); return; }
    adjustMutation.mutate({ userId: targetUserId, delta: amount, reason: reason.trim() });
  };

  const togglePermission = (member: AdminMember, permission: "books" | "points" | "records", enabled: boolean) => {
    setPermissionsMutation.mutate({
      userId: member.id,
      canManageBooks: permission === "books" ? enabled : member.canManageBooks,
      canManagePoints: permission === "points" ? enabled : member.canManagePoints,
      canViewAllRecords: permission === "records" ? enabled : member.canViewAllRecords,
    });
  };

  if (!isSuperAdmin && !canManagePoints && !canViewAllRecords) return null;

  return <div className="admin-controls">
    {isSuperAdmin && <section className="admin-panel role-panel">
      <div className="admin-panel-heading"><span className="admin-panel-icon"><KeyRound size={17} /></span><div><h2>管理員權限</h2><p>最高管理員可分別授予書籍、點數及全站交易紀錄檢視權限；一般管理員無法替他人授權。</p></div></div>
      {membersQuery.isLoading ? <p className="admin-panel-empty">正在載入會員清單…</p> : membersQuery.error ? <p className="admin-panel-error" role="alert">無法載入會員：{membersQuery.error.message}</p> : <>
        {!!membersQuery.data?.length && <label className="admin-search-box"><Search size={16} /><input value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="搜尋會員姓名、信箱或 ID" aria-label="搜尋會員姓名、信箱或 ID" />{memberSearch && <button type="button" aria-label="清除會員搜尋" onClick={() => setMemberSearch("")}><X size={14} /></button>}</label>}
        <div className="admin-member-list">
        {filteredMembers.map((member) => <article className="admin-member-row" key={member.id}>
          <div className="admin-member-identity"><span className="admin-member-avatar"><UserRound size={16} /></span><div><strong>{member.name || member.email || `會員 ${member.id}`}</strong><small>{member.email || "此帳戶未提供信箱"}</small></div></div>
          {member.isSuperAdmin ? <span className="super-admin-badge"><ShieldCheck size={13} />最高管理員・全部權限</span> : <div className="admin-permission-options">
            <label><input type="checkbox" checked={member.canManageBooks} disabled={setPermissionsMutation.isPending} onChange={(event) => togglePermission(member, "books", event.target.checked)} /><span>書籍管理</span></label>
            <label><input type="checkbox" checked={member.canManagePoints} disabled={setPermissionsMutation.isPending} onChange={(event) => togglePermission(member, "points", event.target.checked)} /><span>點數管理</span></label>
            <label><input type="checkbox" checked={member.canViewAllRecords} disabled={setPermissionsMutation.isPending} onChange={(event) => togglePermission(member, "records", event.target.checked)} /><span>查看全站收換書紀錄</span></label>
          </div>}
        </article>)}
        {!membersQuery.data?.length && <p className="admin-panel-empty">目前尚無已登入會員；使用者登入後會出現在清單中。</p>}
        {!!membersQuery.data?.length && !filteredMembers.length && <p className="admin-panel-empty">找不到符合「{memberSearch}」的會員。</p>}
        </div>
      </>}
    </section>}

    {canManagePoints && <section className="admin-panel points-panel">
      <div className="admin-panel-heading"><span className="admin-panel-icon points-panel-icon"><Coins size={17} /></span><div><h2>會員點數調整</h2><p>加點填正整數、扣點填負整數；每筆都會留下操作者、時間、理由與調整後餘額。</p></div></div>
      <div className="admin-points-demo-note"><ShieldCheck size={15} /><span>人工調整、服務點收書與會員兌換共用伺服器點數帳本；訪客本機示範錢包與正式帳本分開保存。</span></div>
      {accountsQuery.isLoading ? <p className="admin-panel-empty">正在載入會員點數帳戶…</p> : accountsQuery.error ? <p className="admin-panel-error" role="alert">無法載入點數帳戶：{accountsQuery.error.message}</p> : <>
        <form className="admin-points-form" onSubmit={adjustPoints}>
          <label className="admin-account-search"><span>搜尋會員</span><div className="admin-search-box"><Search size={15} /><input value={accountSearch} onChange={(event) => setAccountSearch(event.target.value)} placeholder="姓名、信箱或會員 ID" aria-label="搜尋點數調整會員" />{accountSearch && <button type="button" aria-label="清除會員搜尋" onClick={() => setAccountSearch("")}><X size={13} /></button>}</div></label>
          <label className="field-label">會員帳戶<select value={targetUserId ?? ""} onChange={(event) => setTargetUserId(event.target.value || null)} required>
            <option value="" disabled>選擇要調整的會員</option>
            {filteredAccounts.map((account) => <option key={account.id} value={account.id}>{account.name || account.email || `會員 ${account.id}`}（{account.balance} 點）</option>)}
          </select></label>
          {target && <div className="admin-points-current">伺服器帳本餘額 <strong>{target.balance}</strong> 點</div>}
          <label className="field-label">調整點數 <input type="number" step="1" inputMode="numeric" value={delta} onChange={(event) => setDelta(event.target.value)} placeholder="例如 +10 或 -5" required /><small>正數加點，負數扣點；不接受 0 或負餘額。</small></label>
          <label className="field-label">調整原因 <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={3} placeholder="請說明調整原因，此內容會保留在點數流水中。" required /></label>
          <button className="admin-adjust-submit" type="submit" disabled={adjustMutation.isPending || targetUserId === null}>{adjustMutation.isPending ? "正在記帳…" : "確認調整並記入流水"}<Check size={15} /></button>
        </form>
        <div className="admin-ledger-heading"><h3>最近點數調整</h3><span>最多顯示 100 筆</span></div>
        {targetUserId === null ? <p className="admin-panel-empty">選擇會員後即可查看流水。</p> : ledgerQuery.isLoading ? <p className="admin-panel-empty">正在載入點數流水…</p> : ledgerQuery.error ? <p className="admin-panel-error" role="alert">無法載入點數流水：{ledgerQuery.error.message}</p> : ledgerQuery.data?.length ? <div className="admin-ledger-list">{ledgerQuery.data.map((entry) => <article className="admin-ledger-row" key={entry.id}><div><strong className={entry.delta > 0 ? "is-credit" : "is-debit"}>{entry.delta > 0 ? "+" : ""}{entry.delta} 點</strong><span>{entry.reason}</span><small>操作人：{entry.actorName || entry.actorEmail || `會員 ${entry.actorUserId ?? "系統"}`}</small></div><div className="admin-ledger-meta"><strong>餘額 {entry.balanceAfter}</strong><small>{formatAdminDate(entry.createdAt)}</small></div></article>)}</div> : <p className="admin-panel-empty">此會員尚無點數流水紀錄。</p>}
      </>}
    </section>}

    {canViewAllRecords && <section className="admin-panel records-panel">
      <div className="admin-panel-heading"><span className="admin-panel-icon"><History size={17} /></span><div><h2>全站收書／換書紀錄</h2><p>只列出已入帳的服務點收書與成功兌換；每頁 50 筆，較舊紀錄可逐頁查看。</p></div></div>
      {recordsQuery.isLoading ? <p className="admin-panel-empty">正在載入全站收換書紀錄…</p> : recordsQuery.error ? <p className="admin-panel-error" role="alert">無法載入全站紀錄：{recordsQuery.error.message}</p> : recordsQuery.data?.entries.length ? <>
        <div className="admin-ledger-list">{recordsQuery.data.entries.map((entry) => <article className="admin-ledger-row all-record-row" key={entry.id}>
          <div><strong className={entry.entryType === "intake" ? "is-credit" : "is-debit"}>{entry.entryType === "intake" ? "收書入帳" : "兌換書籍"}・{entry.delta > 0 ? "+" : ""}{entry.delta} 點</strong><span>{entry.reason}</span><small>會員：{entry.memberName || entry.memberEmail || `會員 ${entry.userId}`}　·　操作人：{entry.actorName || entry.actorEmail || `會員 ${entry.actorUserId ?? "系統"}`}</small></div>
          <div className="admin-ledger-meta"><strong>餘額 {entry.balanceAfter}</strong><small>{formatAdminDate(entry.createdAt)}</small></div>
        </article>)}</div>
        <div className="records-pagination"><button type="button" disabled={recordsPage === 0} onClick={() => setRecordsPage((page) => Math.max(0, page - 1))}>較新紀錄</button><span>第 {recordsPage + 1} 頁</span><button type="button" disabled={!recordsQuery.data.hasMore} onClick={() => setRecordsPage((page) => page + 1)}>較舊紀錄</button></div>
      </> : <p className="admin-panel-empty">目前沒有已完成的收書或兌換紀錄。</p>}
    </section>}
  </div>;
}
