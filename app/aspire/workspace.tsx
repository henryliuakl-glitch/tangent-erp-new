"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Activity, Building2, ClipboardCheck, Download, FileText,
  Landmark, LayoutDashboard, LogOut, Plus, Scale, Search, Settings, ShieldCheck, Users, Wallet, X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { signOutErp } from "@/lib/sign-out-client";
import {
  ASPIRE_ROLES, GST_TREATMENTS, KIND_LABELS, ROLE_LABELS, asMoney, budgetVariance, capitalPosition,
  countsAsOperating, documentStoragePath, formatNzd, gstAmount, isAllowedDocument, loanBalance,
  monthlyTrend, netMovement, operatingTotals, parseBankCsv, ratioChange, suggestBankMatches, toCsv,
  type GstTreatment, type Movement,
} from "@/lib/aspire/domain";
import type { AspireSnapshot, LedgerView, MemberView, MovementView } from "@/lib/aspire/snapshot";
import type { ActionResult } from "./actions";
import * as actions from "./actions";

type Tab = "overview" | "transactions" | "reimbursements" | "documents" | "approvals" | "shareholders" | "budget" | "bank" | "reports" | "members" | "audit" | "settings";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 disabled:opacity-50";
const field = "mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";
const card = "erp-surface overflow-hidden";
const statusText: Record<string, string> = {
  pending: "待审批", approved: "已审批", rejected: "已驳回", returned: "退回补充", paid: "已付款",
  draft: "草稿", submitted: "已提交", under_review: "审核中", reconciled: "已对账", cancelled: "已取消", disabled: "已停用",
};
const nav: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "财务概览", icon: LayoutDashboard },
  { id: "transactions", label: "交易", icon: Wallet },
  { id: "reimbursements", label: "报销", icon: FileText },
  { id: "documents", label: "凭证", icon: FileText },
  { id: "approvals", label: "审批", icon: ClipboardCheck },
  { id: "shareholders", label: "股东账户", icon: Users },
  { id: "budget", label: "启动预算", icon: Scale },
  { id: "bank", label: "资金账户", icon: Landmark },
  { id: "reports", label: "管理汇总", icon: Activity },
  { id: "members", label: "成员", icon: ShieldCheck },
  { id: "audit", label: "审计", icon: ShieldCheck },
  { id: "settings", label: "设置", icon: Settings },
];

function Status({ value }: { value: string }) {
  const tone = value === "approved" || value === "paid" || value === "reconciled" ? "bg-emerald-50 text-emerald-700"
    : value === "pending" || value === "submitted" || value === "under_review" || value === "draft" || value === "returned" ? "bg-amber-50 text-amber-800"
      : "bg-rose-50 text-rose-700";
  return <span className={"inline-flex rounded-full px-2 py-0.5 text-xs font-semibold " + tone}>{statusText[value] || value}</span>;
}
function Empty({ title, body }: { title: string; body: string }) {
  return <div className="px-5 py-14 text-center text-sm text-slate-500"><p className="font-semibold text-slate-700">{title}</p><p className="mt-1">{body}</p></div>;
}
function fundMovements(rows: MovementView[]): Movement[] {
  return rows.flatMap((row) => {
    if (!["share_capital", "shareholder_loan", "reimbursement_payable", "dividend", "loan_repayment", "personal_advance"].includes(row.type)) return [];
    return [{ shareholderId: row.shareholderId, type: row.type as Movement["type"], direction: row.direction, amount: row.amount }];
  });
}
function nameOf(members: MemberView[], id: string | null) {
  if (!id) return "—";
  return members.find((member) => member.userId === id)?.fullName || id.slice(0, 8);
}

export default function AspireWorkspace({ snapshot }: { snapshot: AspireSnapshot }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("overview");
  const [pending, start] = useTransition();
  const member = snapshot.member;
  const flags = member?.flags;
  const run = (action: () => Promise<ActionResult>, done?: () => void) => {
    start(async () => {
      const result = await action();
      if (!result.ok) toast.error(result.message);
      else {
        toast.success(result.message || "已完成");
        done?.();
        router.refresh();
      }
    });
  };

  if (!member) {
    return <main className="mx-auto flex min-h-screen max-w-lg items-center p-6">
      <section className={card + " w-full p-8"}>
        <Building2 className="mb-3 text-indigo-600" />
        <h1 className="text-2xl font-bold">Aspire Academy Limited</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">这是独立公司的财务工作台。提交申请后需要邮箱验证，再由 Henry 审核开通。</p>
        {snapshot.warning && <p className="mt-3 text-sm text-rose-700">{snapshot.warning}</p>}
        <Link href="/register/aspire" className={primary + " mt-5"}>申请账号</Link>
      </section>
    </main>;
  }
  if (member.status !== "approved" || member.disabledAt) {
    return <main className="mx-auto flex min-h-screen max-w-lg items-center p-6">
      <section className={card + " w-full p-8"}>
        <h1 className="text-xl font-bold">Aspire Academy Limited</h1>
        <p className="my-4 text-sm leading-6 text-slate-600">{member.disabledAt || member.status === "disabled" ? "账号已停用，不能查看财务数据。" : member.status === "rejected" ? "申请未通过。如需重新申请，请返回注册页。" : "申请已提交，等待 Henry 审核。审核通过前不能查看财务数据。"}</p>
        <button className={secondary} onClick={() => void signOutErp()}>退出登录</button>
      </section>
    </main>;
  }

  const visibleNav = nav.filter((item) => item.id !== "members" || flags?.manageAccounts);
  return <div className="min-h-screen bg-[#f5f6fc] text-slate-900">
    <aside className="erp-sidebar">
      <div className="erp-sidebar-brand"><div className="erp-brand-icon"><img src="/favicon.svg" alt="" width={27} height={27} /></div><div><div className="erp-brand-name">tangent<span className="text-[#5555f4]">.</span></div><div className="erp-brand-subtitle">OPERATIONS</div></div></div>
      <div className="erp-sidebar-switch"><div className="erp-fixed-entity gap-2"><Building2 size={16} className="shrink-0 text-indigo-600" /><span className="truncate">Aspire Academy Limited</span></div></div>
      <nav className="erp-sidebar-nav overflow-y-auto" aria-label="功能模块">{visibleNav.map((item) => <button key={item.id} className={"erp-nav-link " + (tab === item.id ? "erp-nav-link-active" : "")} onClick={() => setTab(item.id)}><item.icon className="h-[18px] w-[18px]" /><span>{item.label}</span></button>)}</nav>
      <div className="erp-sidebar-footer">{snapshot.canOpenErp && <Link href="/" className="erp-nav-link"><Building2 size={18} />返回 ERP</Link>}<button className="erp-nav-link erp-signout" onClick={() => void signOutErp()}><LogOut size={18} />退出登录</button></div>
    </aside>
    <div className="px-3 pt-3 md:hidden">
      <div className="erp-surface flex items-center justify-between px-3 py-2"><div className="flex items-center gap-2"><img src="/favicon.svg" alt="" width={22} height={22} /><b>Aspire</b></div><button aria-label="退出登录" onClick={() => void signOutErp()}><LogOut size={16} /></button></div>
      <div className="flex gap-1 overflow-x-auto py-2">{visibleNav.map((item) => <button key={item.id} onClick={() => setTab(item.id)} className={"shrink-0 rounded-lg px-3 py-2 text-xs font-semibold " + (tab === item.id ? "bg-indigo-600 text-white" : "bg-white text-slate-600")}>{item.label}</button>)}</div>
    </div>
    <main>
      <div className="mx-auto max-w-[1440px] space-y-3 px-3 py-3 md:px-5">
        {snapshot.warning && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{snapshot.warning}</div>}
        {snapshot.truncated && <div className="rounded-xl border border-slate-200 bg-white p-3 text-sm">工作台只载入最近 2000 笔交易。更早的记录仍保留在数据库中。</div>}
        {tab === "overview" && <Overview snapshot={snapshot} open={setTab} />}
        {tab === "transactions" && <Transactions snapshot={snapshot} pending={pending} run={run} />}
        {tab === "reimbursements" && <Reimbursements snapshot={snapshot} pending={pending} run={run} />}
        {tab === "documents" && <Documents snapshot={snapshot} pending={pending} run={run} />}
        {tab === "approvals" && <Approvals snapshot={snapshot} pending={pending} run={run} />}
        {tab === "shareholders" && <Shareholders snapshot={snapshot} pending={pending} run={run} />}
        {tab === "budget" && <Budgets snapshot={snapshot} pending={pending} run={run} />}
        {tab === "bank" && <Bank snapshot={snapshot} pending={pending} run={run} />}
        {tab === "reports" && <Reports snapshot={snapshot} />}
        {tab === "members" && flags?.manageAccounts && <Members snapshot={snapshot} pending={pending} run={run} />}
        {tab === "audit" && <Audit snapshot={snapshot} />}
        {tab === "settings" && <SettingsPanel snapshot={snapshot} pending={pending} run={run} />}
      </div>
    </main>
  </div>;
}

function Overview({ snapshot, open }: { snapshot: AspireSnapshot; open: (tab: Tab) => void }) {
  const month = snapshot.today.slice(0, 7);
  const monthRows = snapshot.ledger.filter((row) => row.date.startsWith(month));
  const totals = operatingTotals(monthRows);
  const previous = operatingTotals(snapshot.ledger.filter((row) => row.date.startsWith(previousMonth(month))));
  const change = ratioChange(totals.operatingResult, previous.operatingResult);
  const trend = monthlyTrend(snapshot.ledger).slice(-6);
  const max = Math.max(1, ...trend.flatMap((point) => [point.income, point.expense]));
  const pending = snapshot.ledger.filter((row) => row.status === "pending").length + snapshot.reimbursements.filter((row) => ["submitted", "under_review"].includes(row.status)).length + snapshot.approvals.filter((row) => row.status === "pending").length;
  const payable = snapshot.reimbursements.filter((row) => ["draft", "submitted", "under_review", "returned", "approved"].includes(row.status)).reduce((sum, row) => sum + row.amount, 0);
  const funds = fundMovements(snapshot.movements);
  const capital = netMovement(funds, null, "share_capital") + snapshot.shareholders.reduce((sum, shareholder) => sum + netMovement(funds, shareholder.id, "share_capital"), 0);
  const loans = loanBalance(funds, null) + snapshot.shareholders.reduce((sum, shareholder) => sum + loanBalance(funds, shareholder.id), 0);
  const metrics = [
    ["本月收入", totals.income, "transactions"],
    ["本月支出", totals.expense, "transactions"],
    ["本月经营差额", totals.operatingResult, "reports"],
    ["待报销及待付款", payable, "reimbursements"],
    ["股东出资", capital, "shareholders"],
    ["股东借款净额", loans, "shareholders"],
    ["待审批", pending, "approvals"],
  ] as const;
  return <>
    <header className="erp-page-heading"><p>Aspire Academy / Overview</p><h1>财务概览</h1><p>数字来自已审批的经营收支。出资、借款、转账和未付款报销不计入经营差额。</p></header>
    <div className="erp-metrics grid grid-cols-2 gap-2 lg:grid-cols-4">
      {metrics.map(([label, value, target]) => <button key={label} className="erp-metric-card text-left" onClick={() => open(target)}><span className="text-slate-500">{label}</span><p className="erp-metric-value">{typeof value === "number" && label !== "待审批" ? formatNzd(value) : value}</p><p className="erp-metric-meta text-[10px] text-slate-400">查看 →</p></button>)}
      <button className="erp-metric-card text-left" onClick={() => open("bank")}><span className="text-slate-500">资金账户</span><p className="erp-metric-value">{snapshot.accounts.filter((account) => account.active).length}</p><p className="erp-metric-meta text-[10px] text-slate-400">账面余额不是银行对账余额</p></button>
    </div>
    <div className="grid gap-3 xl:grid-cols-[1.4fr_1fr]">
      <section className={card + " p-4"}>
        <h2 className="font-bold">收支趋势</h2>
        <p className="mt-1 text-xs text-slate-500">已审批经营收入与支出。{change.comparable ? `较上月经营差额 ${Math.round((change.ratio || 0) * 100)}%。` : "上月没有可比较的经营差额。"}</p>
        {trend.every((point) => point.income === 0 && point.expense === 0) ? <Empty title="还没有经营收支" body="审批通过的收入和支出会出现在这里。" /> : <div className="mt-4 flex items-end gap-3 overflow-x-auto">{trend.map((point) => <div key={point.month} className="w-14 shrink-0 text-center text-[10px] text-slate-500"><div className="flex h-28 items-end justify-center gap-1"><div className="w-2 rounded bg-emerald-500" style={{ height: `${point.income / max * 100}%` }} /><div className="w-2 rounded bg-indigo-600" style={{ height: `${point.expense / max * 100}%` }} /></div><div className="mt-1">{point.month.slice(5)}</div></div>)}</div>}
      </section>
      <section className={card + " p-4"}>
        <h2 className="font-bold">待办</h2>
        <button className="flex w-full justify-between border-b py-3 text-left" onClick={() => open("approvals")}><span>待审批事项</span><b>{pending}</b></button>
        <button className="flex w-full justify-between border-b py-3 text-left" onClick={() => open("documents")}><span>缺少凭证的支出</span><b>{missingCount(snapshot)}</b></button>
        <button className="flex w-full justify-between py-3 text-left" onClick={() => open("bank")}><span>未对账银行流水</span><b>{snapshot.lines.filter((line) => line.source === "statement" && line.matchStatus === "unmatched").length}</b></button>
        <div className="mt-3 space-y-2">{snapshot.notices.slice(0, 4).map((notice) => <p key={notice.id} className="text-sm text-slate-600">{notice.title}</p>)}{!snapshot.notices.length && <p className="text-sm text-slate-500">没有新通知。</p>}</div>
      </section>
    </div>
    <section className={card}><div className="flex items-center justify-between border-b px-4 py-3"><h2 className="font-bold">最近交易</h2><button className="text-sm font-semibold text-indigo-600" onClick={() => open("transactions")}>全部</button></div>{snapshot.ledger.length ? <LedgerTable rows={snapshot.ledger.slice(0, 6)} members={snapshot.members} /> : <Empty title="还没有交易" body="新增的记录会显示在这里。" />}</section>
  </>;
}

function previousMonth(month: string) {
  const [year, value] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, value - 2, 1));
  return date.toISOString().slice(0, 7);
}
function missingCount(snapshot: AspireSnapshot) {
  const linked = new Set(snapshot.documents.map((doc) => doc.ledgerId).filter(Boolean));
  const claims = new Set(snapshot.documents.map((doc) => doc.reimbursementId).filter(Boolean));
  return snapshot.ledger.filter((row) => row.kind === "expense" && !row.voidedAt && !linked.has(row.id)).length
    + snapshot.reimbursements.filter((row) => !["cancelled", "rejected"].includes(row.status) && !claims.has(row.id)).length;
}

function LedgerTable({ rows, members, onOpen }: { rows: LedgerView[]; members: MemberView[]; onOpen?: (row: LedgerView) => void }) {
  return <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm"><thead className="bg-slate-50 text-slate-500"><tr>{["编号", "日期", "类型", "说明", "状态", "金额"].map((heading) => <th key={heading} className="px-4 py-3 text-left font-medium">{heading}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="border-t"><td className="px-4 py-3">{onOpen ? <button className="font-semibold text-indigo-600" onClick={() => onOpen(row)}>{row.number}</button> : row.number}</td><td className="px-4 py-3">{row.date}</td><td className="px-4 py-3">{KIND_LABELS[row.kind] || row.kind}</td><td className="px-4 py-3">{row.description}<div className="text-xs text-slate-400">{nameOf(members, row.createdBy)}</div></td><td className="px-4 py-3"><Status value={row.status} /></td><td className="px-4 py-3 font-semibold">{formatNzd(row.amount)}</td></tr>)}</tbody></table></div>;
}

function Transactions({ snapshot, pending, run }: PanelProps) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<LedgerView | null>(null);
  const rows = useMemo(() => snapshot.ledger.filter((row) => (kind === "all" || row.kind === kind) && (status === "all" || row.status === status) && (!query || `${row.number} ${row.description} ${row.counterparty}`.toLowerCase().includes(query.toLowerCase()))), [snapshot.ledger, query, kind, status]);
  const visible = rows.slice(page * 20, page * 20 + 20);
  return <section className={card}>
    <div className="flex flex-wrap items-center gap-2 border-b p-3">
      <div className="flex items-center gap-2 rounded-md border px-2"><Search size={14} /><input aria-label="搜索交易" className="w-40 py-2 outline-none" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} placeholder="编号、说明、对方" /></div>
      <select aria-label="类型" className="rounded-md border p-2" value={kind} onChange={(event) => { setKind(event.target.value); setPage(0); }}><option value="all">全部类型</option>{Object.entries(KIND_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      <select aria-label="状态" className="rounded-md border p-2" value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }}><option value="all">全部状态</option>{Object.entries(statusText).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      <div className="flex-1" />
      {snapshot.member?.flags.record && <button className={primary} onClick={() => setOpen(true)}><Plus size={14} />记一笔</button>}
    </div>
    <div className="md:hidden">{visible.map((row) => <button key={row.id} className="block w-full border-b p-4 text-left" onClick={() => setActive(row)}><div className="flex justify-between"><b>{row.description}</b><span>{formatNzd(row.amount)}</span></div><p className="mt-1 text-xs text-slate-500">{row.date} · {KIND_LABELS[row.kind] || row.kind} · {statusText[row.status] || row.status}</p></button>)}</div>
    <div className="hidden md:block">{visible.length ? <LedgerTable rows={visible} members={snapshot.members} onOpen={setActive} /> : <Empty title="没有符合条件的交易" body="调整筛选，或登记一笔新交易。" />}</div>
    <div className="flex items-center justify-between p-3 text-xs text-slate-500"><span>{rows.length} 笔</span><span className="flex gap-2"><button disabled={page === 0} onClick={() => setPage((value) => value - 1)}>上一页</button><button disabled={(page + 1) * 20 >= rows.length} onClick={() => setPage((value) => value + 1)}>下一页</button></span></div>
    {open && <EntryDialog snapshot={snapshot} pending={pending} onClose={() => setOpen(false)} onSubmit={(payload) => run(() => actions.addTransaction(payload), () => setOpen(false))} />}
    {active && <Detail row={active} snapshot={snapshot} pending={pending} run={run} onClose={() => setActive(null)} />}
  </section>;
}

type PanelProps = { snapshot: AspireSnapshot; pending: boolean; run: (action: () => Promise<ActionResult>, done?: () => void) => void };

function EntryDialog({ snapshot, pending, onClose, onSubmit, initial }: { snapshot: AspireSnapshot; pending: boolean; onClose: () => void; onSubmit: (payload: Record<string, unknown>) => void; initial?: LedgerView }) {
  const [kind, setKind] = useState(initial?.kind || "expense");
  const [treatment, setTreatment] = useState(initial?.gstTreatment || "none");
  const preview = gstAmount({ registered: snapshot.settings.registered, rate: snapshot.settings.rate, effectiveOn: snapshot.settings.effectiveOn, date: initial?.date || snapshot.today, treatment: treatment as GstTreatment, amount: initial?.amount || 0 });
  return <div className="fixed inset-0 z-[80] flex justify-end bg-slate-900/40" onClick={onClose}><form className="h-full w-full max-w-lg space-y-3 overflow-y-auto bg-white p-6" onClick={(event) => event.stopPropagation()} onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const amount = asMoney(form.get("amount"));
    const date = String(form.get("date"));
    const gst = gstAmount({ registered: snapshot.settings.registered, rate: snapshot.settings.rate, effectiveOn: snapshot.settings.effectiveOn, date, treatment: String(form.get("gst")) as GstTreatment, amount });
    if (!gst.ok) { toast.error(gst.message); return; }
    const payload = {
      p_date: date, p_kind: form.get("kind"), p_amount: amount, p_description: form.get("description"),
      p_counterparty: empty(form.get("counterparty")), p_category_id: empty(form.get("category")), p_gst_treatment: form.get("gst"),
      p_payment_account_id: empty(form.get("account")), p_payment_method: empty(form.get("method")), p_shareholder_id: empty(form.get("shareholder")),
      p_budget_item_id: empty(form.get("budget")), p_transfer_account_id: empty(form.get("transfer")), p_funding_type: empty(form.get("funding")),
    };
    onSubmit(initial ? { p_id: initial.id, ...payload } : payload);
  }}>
    <div className="flex items-start justify-between"><div><h2 className="text-xl font-bold">{initial ? "修改未入账记录" : "新增交易"}</h2><p className="text-sm text-slate-500">提交后进入审批。GST 默认不征税。</p></div><button type="button" aria-label="关闭" onClick={onClose}><X /></button></div>
    <label>类型<select name="kind" className={field} value={kind} onChange={(event) => setKind(event.target.value)}>{Object.entries(KIND_LABELS).filter(([key]) => key !== "reimbursement").map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label>日期<input name="date" type="date" required defaultValue={initial?.date || snapshot.today} className={field} /></label>
    <label>金额 NZD<input name="amount" type="number" min="0.01" step="0.01" required defaultValue={initial?.amount} className={field} /></label>
    <label>分类<select name="category" className={field} defaultValue={initial?.categoryId || ""}><option value="">不指定</option>{snapshot.categories.filter((category) => category.active).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
    <label>GST<select name="gst" className={field} value={treatment} onChange={(event) => setTreatment(event.target.value)}>{GST_TREATMENTS.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
    <p className="text-xs text-slate-500">{preview.ok ? `税额 ${formatNzd(preview.gst)}。税率来自公司设置，未配置时不能按含税入账。` : preview.message}</p>
    <label>付款账户<select name="account" className={field} defaultValue={initial?.paymentAccountId || ""}><option value="">尚未指定</option>{snapshot.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
    {kind === "transfer" && <label>转入账户<select name="transfer" className={field} defaultValue={initial?.transferAccountId || ""}><option value="">选择账户</option>{snapshot.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>}
    <label>方式<input name="method" className={field} defaultValue={initial?.paymentMethod} placeholder="转账、现金、卡或其他" /></label>
    <label>对方<input name="counterparty" className={field} defaultValue={initial?.counterparty} /></label>
    <label>股东<select name="shareholder" className={field} defaultValue={initial?.shareholderId || ""}><option value="">不关联</option>{snapshot.shareholders.map((shareholder) => <option key={shareholder.id} value={shareholder.id}>{shareholder.name}</option>)}</select></label>
    <label>预算项目<select name="budget" className={field} defaultValue={initial?.budgetItemId || ""}><option value="">不关联</option>{snapshot.budgets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>资金来源<select name="funding" className={field} defaultValue={initial?.fundingType || ""}><option value="">经营收支，不记入股东资金</option><option value="share_capital">股本</option><option value="shareholder_loan">股东借款</option><option value="reimbursement_payable">应付报销</option><option value="dividend">股息</option><option value="loan_repayment">借款偿还</option></select></label>
    <label>用途<textarea name="description" required minLength={2} defaultValue={initial?.description} className={field} rows={4} /></label>
    <button className={primary} disabled={pending}>提交</button>
  </form></div>;
}
function empty(value: FormDataEntryValue | null) {
  const text = String(value || "").trim();
  return text || null;
}

function Detail({ row, snapshot, pending, run, onClose }: { row: LedgerView; snapshot: AspireSnapshot; pending: boolean; run: PanelProps["run"]; onClose: () => void }) {
  const mine = row.createdBy === snapshot.member?.userId;
  const canDecide = !!snapshot.member?.flags.approveFinance && !mine && ["pending", "returned"].includes(row.status);
  const [editing, setEditing] = useState(false);
  return <div className="fixed inset-0 z-[80] flex justify-end bg-slate-900/40" onClick={onClose}><section className="h-full w-full max-w-lg overflow-y-auto bg-white p-6" onClick={(event) => event.stopPropagation()}>
    <div className="flex justify-between"><h2 className="text-xl font-bold">{row.number}</h2><button aria-label="关闭" onClick={onClose}><X /></button></div>
    <div className="mt-3"><Status value={row.status} /></div>
    <p className="mt-4 text-3xl font-bold">{formatNzd(row.amount)}</p>
    <dl className="mt-4 space-y-3 text-sm">{[["日期", row.date], ["类型", KIND_LABELS[row.kind] || row.kind], ["说明", row.description], ["GST", `${row.gstTreatment} / ${formatNzd(row.gstAmount)}`], ["付款状态", row.paymentStatus], ["提交人", nameOf(snapshot.members, row.createdBy)], ["审批人", nameOf(snapshot.members, row.reviewedBy)]].map(([key, value]) => <div key={key} className="border-b pb-2"><dt className="text-xs text-slate-500">{key}</dt><dd>{value}</dd></div>)}</dl>
    {canDecide && <div className="mt-4 flex gap-2"><button className={primary} disabled={pending} onClick={() => run(() => actions.decideTransaction(row.id, "approved", ""))}>通过</button><button className={secondary} disabled={pending} onClick={() => run(() => actions.decideTransaction(row.id, "returned", "请补充材料"))}>退回</button><button className={secondary} disabled={pending} onClick={() => run(() => actions.decideTransaction(row.id, "rejected", ""))}>驳回</button></div>}
    {snapshot.member?.flags.pay && row.status === "approved" && ["income", "expense"].includes(row.kind) && row.paymentStatus !== "paid" && <form className="mt-4 space-y-2" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); run(() => actions.markPaid(row.id, String(form.get("account")), String(form.get("date")), String(form.get("method") || ""))); }}><p className="text-sm font-semibold">登记实际收付款</p><select name="account" required className={field}>{snapshot.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select><input name="date" type="date" required defaultValue={snapshot.today} className={field} /><input name="method" placeholder="付款方式" className={field} /><button className={primary} disabled={pending}>确认收付</button></form>}
    {mine && ["pending", "returned"].includes(row.status) && <button className={secondary + " mt-4"} onClick={() => setEditing(true)}>修改</button>}
    {snapshot.member?.flags.record && row.status === "approved" && !row.voidedAt && !row.reversalOf && <form className="mt-4 space-y-2" onSubmit={(event) => { event.preventDefault(); const reason = String(new FormData(event.currentTarget).get("reason") || ""); run(() => actions.reverseTransaction(row.id, reason)); }}><p className="text-sm font-semibold">冲销</p><textarea name="reason" required minLength={2} className={field} placeholder="冲销原因" /><button className={secondary} disabled={pending}>提交冲销审批</button></form>}
    {editing && <EntryDialog snapshot={snapshot} pending={pending} initial={row} onClose={() => setEditing(false)} onSubmit={(payload) => run(() => actions.updateTransaction(payload), () => setEditing(false))} />}
  </section></div>;
}

function Reimbursements({ snapshot, pending, run }: PanelProps) {
  const [lines, setLines] = useState([{ description: "", amount: "" }]);
  const mine = snapshot.member?.userId;
  return <div className="space-y-3">
    {snapshot.member?.flags.submit && <form className={card + " space-y-3 p-4"} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      run(() => actions.saveReimbursement({
        p_id: null, p_payer_user_id: empty(form.get("payer")) || mine, p_payer_name: empty(form.get("payerName")),
        p_expense_date: form.get("date"), p_purpose: form.get("purpose"), p_category_id: empty(form.get("category")),
        p_items: lines.map((line) => ({ description: line.description, amount: asMoney(line.amount) })),
      }), () => setLines([{ description: "", amount: "" }]));
    }}>
      <h2 className="font-bold">新建报销</h2>
      <p className="text-xs text-slate-500">草稿可以合并多笔费用。审批通过不等于已付款，付款后才记一笔公司支出。</p>
      <label>费用日期<input name="date" type="date" required defaultValue={snapshot.today} className={field} /></label>
      <label>用途<input name="purpose" required className={field} /></label>
      <label>垫付人<select name="payer" className={field} defaultValue={mine}>{snapshot.members.map((person) => <option key={person.userId} value={person.userId}>{person.fullName}</option>)}</select></label>
      <input name="payerName" className={field} placeholder="若垫付人没有账号，填写姓名" />
      {lines.map((line, index) => <div key={index} className="grid grid-cols-[1fr_120px] gap-2"><input aria-label="明细说明" className={field} value={line.description} onChange={(event) => setLines(lines.map((item, itemIndex) => itemIndex === index ? { ...item, description: event.target.value } : item))} /><input aria-label="明细金额" type="number" min="0.01" step="0.01" className={field} value={line.amount} onChange={(event) => setLines(lines.map((item, itemIndex) => itemIndex === index ? { ...item, amount: event.target.value } : item))} /></div>)}
      <button type="button" className={secondary} onClick={() => setLines([...lines, { description: "", amount: "" }])}>添加明细</button>
      <button className={primary} disabled={pending}>保存草稿</button>
    </form>}
    <section className={card}>{snapshot.reimbursements.length ? snapshot.reimbursements.map((row) => <article key={row.id} className="border-b p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><b>{row.reference}</b><p className="text-sm text-slate-500">{row.purpose} · {nameOf(snapshot.members, row.applicantId)} · {formatNzd(row.amount)}</p></div><Status value={row.status} /></div>
      <div className="mt-3 flex flex-wrap gap-2">{row.applicantId === mine && ["draft", "returned"].includes(row.status) && <button className={secondary} disabled={pending} onClick={() => run(() => actions.transitionReimbursement({ id: row.id, action: "submit" }))}>提交</button>}
        {row.applicantId !== mine && snapshot.member?.flags.approveFinance && row.status === "submitted" && <button className={secondary} disabled={pending} onClick={() => run(() => actions.transitionReimbursement({ id: row.id, action: "review" }))}>开始审核</button>}
        {row.applicantId !== mine && snapshot.member?.flags.approveFinance && row.status === "under_review" && <>
          <button className={primary} disabled={pending} onClick={() => run(() => actions.transitionReimbursement({ id: row.id, action: "approve" }))}>通过</button>
          <button className={secondary} disabled={pending} onClick={() => run(() => actions.transitionReimbursement({ id: row.id, action: "return", comment: "请补充材料" }))}>退回</button>
          <button className={secondary} disabled={pending} onClick={() => run(() => actions.transitionReimbursement({ id: row.id, action: "reject" }))}>驳回</button>
        </>}
        {snapshot.member?.flags.pay && row.status === "approved" && <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); run(() => actions.transitionReimbursement({ id: row.id, action: "pay", paymentAccount: String(form.get("account")), paidOn: String(form.get("date")) })); }}><select name="account" required className="rounded-md border p-2">{snapshot.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select><input name="date" type="date" required defaultValue={snapshot.today} className="rounded-md border p-2" /><button className={primary} disabled={pending}>登记付款</button></form>}
      </div></article>) : <Empty title="还没有报销" body="报销有独立流程，不会自动算进公司支出。" />}</section>
  </div>;
}

function Documents({ snapshot, pending, run }: PanelProps) {
  const [confirmed, setConfirmed] = useState(false);
  async function upload(file: File, form: FormData) {
    if (!confirmed) { toast.error("请先确认发票内容。"); return; }
    if (!isAllowedDocument(file.type, file.size)) { toast.error("只接受 10MB 以内的 PDF、JPG、PNG 或 WEBP。"); return; }
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const path = documentStoragePath(user.id, crypto.randomUUID(), file.name);
    const uploaded = await supabase.storage.from("aspire-documents").upload(path, file, { contentType: file.type, upsert: false });
    if (uploaded.error) { toast.error(uploaded.error.message); return; }
    run(() => actions.registerDocument({
      p_path: path, p_name: file.name, p_mime: file.type, p_size: file.size,
      p_ledger_id: empty(form.get("ledger")), p_reimbursement_id: empty(form.get("reimbursement")),
      p_invoice_number: empty(form.get("invoice")), p_supplier: empty(form.get("supplier")),
      p_document_date: empty(form.get("date")), p_amount: form.get("amount") ? asMoney(form.get("amount")) : null, p_confirmed: true,
    }));
  }
  return <div className="space-y-3">
    <form className={card + " space-y-3 p-4"} onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); const file = form.get("file"); if (file instanceof File) void upload(file, form); }}>
      <h2 className="font-bold">上传凭证</h2>
      <p className="text-xs text-slate-500">自动识别尚未配置。请人工填写发票编号、供应商、日期和金额，并确认后保存。文件只进 Aspire 的私有存储。</p>
      <input name="file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required className={field} />
      <input name="camera" type="file" accept="image/*" capture="environment" className={field} onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; const form = new FormData(event.currentTarget.form || undefined); void upload(file, form); }} />
      <div className="grid gap-2 md:grid-cols-2"><input name="invoice" placeholder="发票编号" className={field} /><input name="supplier" placeholder="供应商" className={field} /><input name="date" type="date" className={field} /><input name="amount" type="number" step="0.01" placeholder="金额" className={field} /></div>
      <select name="ledger" className={field}><option value="">不关联交易</option>{snapshot.ledger.slice(0, 100).map((row) => <option key={row.id} value={row.id}>{row.number} {row.description}</option>)}</select>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />我已核对发票内容</label>
      <button className={primary} disabled={pending || !confirmed}>保存凭证</button>
    </form>
    <section className={card}>{snapshot.documents.length ? snapshot.documents.map((doc) => <div key={doc.id} className="flex items-center justify-between gap-3 border-b p-4"><div><b>{doc.fileName}</b><p className="text-xs text-slate-500">{doc.invoiceNumber || "无发票号"} · {doc.supplier || "无供应商"}{doc.duplicateOf ? " · 可能重复" : ""}</p></div><button className={secondary} onClick={() => run(async () => { const result = await actions.signDocument(doc.id); if (result.ok && result.url) window.open(result.url, "_blank", "noopener,noreferrer"); return result; })}>打开</button></div>) : <Empty title="还没有凭证" body="支出和报销可以在这里关联发票。" />}</section>
    <p className="text-sm text-slate-500">缺少凭证：{missingCount(snapshot)} 项。</p>
  </div>;
}

function Approvals({ snapshot, pending, run }: PanelProps) {
  const queue = [
    ...snapshot.ledger.filter((row) => row.status === "pending").map((row) => ({ id: row.id, kind: "ledger" as const, title: row.description, amount: row.amount, author: row.createdBy, status: row.status })),
    ...snapshot.reimbursements.filter((row) => ["submitted", "under_review"].includes(row.status)).map((row) => ({ id: row.id, kind: "reimbursement" as const, title: row.purpose, amount: row.amount, author: row.applicantId, status: row.status })),
    ...snapshot.approvals.filter((row) => row.status === "pending").map((row) => ({ id: row.id, kind: "approval" as const, title: row.subject, amount: row.amount || 0, author: row.requestedBy, status: row.status })),
  ];
  return <div className="space-y-3">
    <section className={card}>{queue.length ? queue.map((item) => {
      const own = item.author === snapshot.member?.userId;
      const can = !!snapshot.member?.flags.approveFinance && !own;
      return <div key={item.kind + item.id} className="flex flex-wrap items-center justify-between gap-2 border-b p-4"><div><b>{item.title}</b><p className="text-xs text-slate-500">{nameOf(snapshot.members, item.author)} · {formatNzd(item.amount)} · {item.status}</p>{own && <p className="text-xs text-amber-700">不能审核自己提交的记录。</p>}</div>{can && <div className="flex flex-wrap gap-2">
        {item.kind === "ledger" && <><button className={primary} disabled={pending} onClick={() => run(() => actions.decideTransaction(item.id, "approved", ""))}>通过</button><button className={secondary} disabled={pending} onClick={() => run(() => actions.decideTransaction(item.id, "returned", "请补充材料"))}>退回</button><button className={secondary} disabled={pending} onClick={() => run(() => actions.decideTransaction(item.id, "rejected", ""))}>驳回</button></>}
        {item.kind === "reimbursement" && item.status === "submitted" && <button className={secondary} disabled={pending} onClick={() => run(() => actions.transitionReimbursement({ id: item.id, action: "review" }))}>开始审核</button>}
        {item.kind === "reimbursement" && item.status === "under_review" && <><button className={primary} disabled={pending} onClick={() => run(() => actions.transitionReimbursement({ id: item.id, action: "approve" }))}>通过</button><button className={secondary} disabled={pending} onClick={() => run(() => actions.transitionReimbursement({ id: item.id, action: "return", comment: "请补充材料" }))}>退回</button><button className={secondary} disabled={pending} onClick={() => run(() => actions.transitionReimbursement({ id: item.id, action: "reject" }))}>驳回</button></>}
        {item.kind === "approval" && <><button className={primary} disabled={pending} onClick={() => run(() => actions.decideApproval(item.id, "approved", ""))}>通过</button><button className={secondary} disabled={pending} onClick={() => run(() => actions.decideApproval(item.id, "returned", "请补充材料"))}>退回</button><button className={secondary} disabled={pending} onClick={() => run(() => actions.decideApproval(item.id, "rejected", ""))}>驳回</button></>}
      </div>}</div>;
    }) : <Empty title="没有待审批事项" body="报销、支出、出资和预算会汇总在这里。" />}</section>
    {snapshot.member?.flags.manageAccounts && <RuleEditor snapshot={snapshot} pending={pending} run={run} />}
    <p className="text-xs text-slate-500">金额门槛留空表示不按金额限制。报销始终不能由申请人自己审批。具体门槛由股东另行配置。</p>
  </div>;
}
function RuleEditor({ snapshot, pending, run }: PanelProps) {
  return <form className={card + " grid gap-2 p-4 md:grid-cols-3"} onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const min = String(form.get("min") || "").trim();
    run(() => actions.saveRule({
      p_id: empty(form.get("id")), p_subject: form.get("subject"), p_mode: form.get("mode"),
      p_min_amount: min ? asMoney(min) : null, p_approver_ids: String(form.get("approvers") || "").split(",").map((item) => item.trim()).filter(Boolean),
      p_block_self: form.get("self") === "on", p_active: true,
    }));
  }}>
    <h2 className="font-bold md:col-span-3">审批规则</h2>
    <select name="id" className={field}><option value="">新增规则</option>{snapshot.rules.map((rule) => <option key={rule.id} value={rule.id}>{rule.subject} / {rule.mode} / {rule.minAmount ?? "不限金额"}</option>)}</select>
    <select name="subject" className={field}>{["reimbursement", "expense", "income", "capital", "loan", "budget", "adjustment", "transfer"].map((subject) => <option key={subject}>{subject}</option>)}</select>
    <select name="mode" className={field}><option value="single">单人</option><option value="any">任一</option><option value="all">全部指定人</option></select>
    <input name="min" className={field} placeholder="金额门槛，留空表示不限" />
    <input name="approvers" className={field} placeholder="指定审批人用户编号，逗号分隔" />
    <label className="flex items-center gap-2 text-sm"><input name="self" type="checkbox" defaultChecked />禁止自我审批</label>
    <button className={primary} disabled={pending}>保存规则</button>
  </form>;
}

function Shareholders({ snapshot, pending, run }: PanelProps) {
  const canEdit = !!snapshot.member?.flags.manageAccounts || !!snapshot.member?.flags.record;
  return <div className="space-y-3">
    {canEdit && <form className={card + " grid gap-2 p-4 md:grid-cols-2"} onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); const agreed = String(form.get("agreed") || "").trim(); run(() => actions.saveShareholder({ p_id: null, p_name: form.get("name"), p_member_user_id: empty(form.get("member")), p_agreed_capital: agreed ? asMoney(agreed) : null, p_active: true })); }}>
      <h2 className="font-bold md:col-span-2">添加股东</h2>
      <input name="name" required placeholder="股东名称" className={field} />
      <select name="member" className={field}><option value="">不绑定登录账号</option>{snapshot.members.map((person) => <option key={person.userId} value={person.userId}>{person.fullName}</option>)}</select>
      <input name="agreed" className={field} placeholder="约定出资，留空表示尚未约定" />
      <p className="text-xs text-slate-500 md:col-span-2">系统不预设出资金额。超出约定的部分不会自动改记为借款。</p>
      <button className={primary} disabled={pending}>保存</button>
    </form>}
    <div className="grid gap-3 md:grid-cols-2">{snapshot.shareholders.length ? snapshot.shareholders.map((shareholder) => {
      const contributed = netMovement(fundMovements(snapshot.movements), shareholder.id, "share_capital");
      const position = capitalPosition(shareholder.agreedCapital, contributed);
      return <section key={shareholder.id} className={card + " p-4"}><h3 className="font-bold">{shareholder.name}</h3><p className="mt-2 text-sm">实际出资 {formatNzd(position.contributed)}</p><p className="text-sm">约定出资 {position.agreed == null ? "未设置" : formatNzd(position.agreed)}</p><p className="text-sm">剩余义务 {position.remaining == null ? "—" : formatNzd(position.remaining)}</p><p className="text-sm">借款净额 {formatNzd(loanBalance(fundMovements(snapshot.movements), shareholder.id))}</p>{position.excess > 0 && <p className="mt-2 text-sm text-amber-800">已超出约定出资 {formatNzd(position.excess)}。是否确认为借款由协议决定。</p>}</section>;
    }) : <section className={card}><Empty title="还没有股东账户" body="三方股东需要分别建立，出资上限由协议填写。" /></section>}</div>
    <section className={card}>{snapshot.movements.length ? snapshot.movements.slice(0, 30).map((movement) => <div key={movement.id} className="flex justify-between border-b p-3 text-sm"><span>{movement.occurredOn} · {movement.type} · {movement.direction === "increase" ? "+" : "−"}{formatNzd(movement.amount)}</span><span>{movement.shareholderId ? snapshot.shareholders.find((item) => item.id === movement.shareholderId)?.name : "未归属"}</span></div>) : <Empty title="还没有股东资金往来" body="已审批的出资和借款会记在这里，不计入经营收入。" />}</section>
  </div>;
}

function Budgets({ snapshot, pending, run }: PanelProps) {
  return <div className="space-y-3">
    {snapshot.member?.flags.record && <form className={card + " grid gap-2 p-4 md:grid-cols-2"} onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); const planned = String(form.get("planned") || "").trim(); run(() => actions.saveBudget({ p_id: empty(form.get("id")), p_name: form.get("name"), p_category_id: null, p_planned: planned ? asMoney(planned) : null, p_funding: form.get("funding"), p_payer: form.get("payer"), p_notes: form.get("notes"), p_action: "save" })); }}>
      <h2 className="font-bold md:col-span-2">预算项目</h2>
      <select name="id" className={field}><option value="">新增</option>{snapshot.budgets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      <input name="name" required placeholder="项目名称" className={field} />
      <input name="planned" placeholder="预计金额，留空表示未填写" className={field} />
      <input name="funding" placeholder="资金来源" className={field} />
      <input name="payer" placeholder="付款人" className={field} />
      <input name="notes" placeholder="备注" className={field} />
      <button className={primary} disabled={pending}>保存</button>
    </form>}
    <div className="grid gap-3 md:grid-cols-2">{snapshot.budgets.map((item) => {
      const actual = snapshot.ledger.filter((row) => row.budgetItemId === item.id && countsAsOperating(row) && row.kind === "expense").reduce((sum, row) => sum + row.amount, 0);
      const variance = budgetVariance({ planned: item.planned, actual });
      return <section key={item.id} className={card + " p-4"}><div className="flex justify-between"><b>{item.name}</b><Status value={item.status} /></div><p className="mt-2 text-sm">预计 {item.planned == null ? "未填写" : formatNzd(item.planned)}</p><p className="text-sm">实际 {formatNzd(actual)}</p><p className="text-sm">差额 {variance.variance == null ? "—" : formatNzd(variance.variance)}</p>{variance.over && <p className="mt-2 text-sm text-rose-700">已超过预计预算。</p>}{snapshot.member?.flags.record && <button className={secondary + " mt-3"} disabled={pending} onClick={() => run(() => actions.saveBudget({ p_id: item.id, p_name: item.name, p_category_id: item.categoryId, p_planned: item.planned, p_funding: item.funding, p_payer: item.payer, p_notes: item.notes, p_action: "submit" }))}>提交审批</button>}</section>;
    })}</div>
  </div>;
}

function Bank({ snapshot, pending, run }: PanelProps) {
  const [account, setAccount] = useState(snapshot.accounts[0]?.id || "");
  const [csv, setCsv] = useState("");
  const [pickedLines, setPickedLines] = useState<string[]>([]);
  const [pickedBooks, setPickedBooks] = useState<string[]>([]);
  const parsed = csv.trim() ? parseBankCsv(csv) : { rows: [], errors: [] };
  const statement = snapshot.lines.filter((line) => line.source === "statement" && line.matchStatus === "unmatched" && (!account || line.accountId === account));
  const suggestions = suggestBankMatches({ lines: statement, entries: snapshot.ledger.filter((row) => row.status === "approved" && !row.voidedAt) });
  return <div className="space-y-3">
    <div className="grid gap-3 md:grid-cols-2">{snapshot.accounts.map((item) => {
      const balance = asMoney(item.opening + snapshot.lines.filter((line) => line.accountId === item.id && line.source === "book").reduce((sum, line) => sum + (line.direction === "in" ? line.amount : -line.amount), 0));
      return <section key={item.id} className={card + " p-4"}><h3 className="font-bold">{item.name}</h3><p className="mt-2 text-sm">账面余额 {formatNzd(balance)}</p><p className="text-sm">银行对账余额 {item.statementBalance == null ? "未填写" : formatNzd(item.statementBalance)}</p><p className="text-xs text-slate-500">审批通过本身不会改变这两个余额。</p></section>;
    })}{!snapshot.accounts.length && <section className={card}><Empty title="还没有资金账户" body="可以建立银行、储蓄、现金或备用金账户。" /></section>}</div>
    {snapshot.member?.flags.record && <form className={card + " grid gap-2 p-4 md:grid-cols-3"} onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); run(() => actions.saveBankAccount({ p_id: null, p_name: form.get("name"), p_kind: form.get("kind"), p_opening: asMoney(form.get("opening")), p_active: true })); }}><input name="name" required placeholder="账户名称" className={field} /><select name="kind" className={field}><option value="business">公司银行</option><option value="savings">储蓄</option><option value="cash">现金</option><option value="petty_cash">备用金</option><option value="other">其他</option></select><input name="opening" type="number" step="0.01" defaultValue="0" className={field} /><button className={primary} disabled={pending}>添加账户</button></form>}
    {snapshot.member?.flags.record && account && <form className={card + " space-y-2 p-4"} onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); run(() => actions.setStatement(account, asMoney(form.get("balance")), String(form.get("date")))); }}><h2 className="font-bold">登记银行对账余额</h2><select aria-label="账户" className={field} value={account} onChange={(event) => setAccount(event.target.value)}>{snapshot.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><input name="balance" type="number" step="0.01" required className={field} /><input name="date" type="date" required className={field} /><button className={secondary} disabled={pending}>保存对账余额</button></form>}
    <section className={card + " space-y-3 p-4"}><h2 className="font-bold">导入银行 CSV</h2><textarea aria-label="银行 CSV" className={field} rows={5} value={csv} onChange={(event) => setCsv(event.target.value)} placeholder={"Date,Amount,Description,Reference"} /><p className="text-xs text-slate-500">{parsed.errors.join(" ") || `可导入 ${parsed.rows.length} 行。重复流水会跳过。`}</p>{snapshot.member?.flags.record && <button className={primary} disabled={pending || !account} onClick={() => run(() => actions.importBankLines(account, parsed.rows), () => setCsv(""))}>导入到所选账户</button>}</section>
    <section className={card + " p-4"}><h2 className="font-bold">未匹配流水</h2>{suggestions.map((item) => <p key={item.lineId} className="mt-2 text-sm">建议匹配 {item.lineId.slice(0, 8)} → {snapshot.ledger.find((row) => row.id === item.entryId)?.number}<button className="ml-2 text-indigo-600" disabled={pending} onClick={() => run(() => actions.confirmMatch([item.lineId], [item.entryId]))}>确认</button></p>)}
      {statement.map((line) => <label key={line.id} className="mt-2 flex gap-2 text-sm"><input type="checkbox" checked={pickedLines.includes(line.id)} onChange={(event) => setPickedLines(event.target.checked ? [...pickedLines, line.id] : pickedLines.filter((id) => id !== line.id))} />{line.date} {line.direction === "in" ? "+" : "−"}{formatNzd(line.amount)} {line.description}</label>)}
      {snapshot.ledger.filter((row) => row.status === "approved").slice(0, 20).map((row) => <label key={row.id} className="mt-1 flex gap-2 text-sm"><input type="checkbox" checked={pickedBooks.includes(row.id)} onChange={(event) => setPickedBooks(event.target.checked ? [...pickedBooks, row.id] : pickedBooks.filter((id) => id !== row.id))} />{row.number} {formatNzd(row.amount)}</label>)}
      <button className={secondary + " mt-3"} disabled={pending} onClick={() => run(() => actions.confirmMatch(pickedLines, pickedBooks), () => { setPickedLines([]); setPickedBooks([]); })}>按合计金额匹配</button>
      {!statement.length && <p className="mt-3 text-sm text-slate-500">没有未匹配的银行流水。</p>}
    </section>
  </div>;
}

function Reports({ snapshot }: { snapshot: AspireSnapshot }) {
  const totals = operatingTotals(snapshot.ledger);
  const rows = Object.entries(KIND_LABELS).map(([kind, label]) => [label, snapshot.ledger.filter((row) => row.kind === kind && row.status === "approved" && !row.voidedAt && !row.reversalOf).reduce((sum, row) => sum + row.amount, 0)] as const);
  function download() {
    if (!snapshot.member?.flags.exportData) return;
    const csv = toCsv(["Number", "Date", "Kind", "Amount", "GST", "Status", "Description"], snapshot.ledger.map((row) => [row.number, row.date, row.kind, row.amount, row.gstAmount, row.status, row.description]));
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = "aspire-management-report.csv"; link.click();
    URL.revokeObjectURL(url);
  }
  return <section className={card + " p-5 print:shadow-none"}>
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-xl font-bold">内部管理汇总</h2><p className="text-sm text-slate-500">这不是损益表、资产负债表或税务申报。复式记账尚未启用。</p></div><div className="flex gap-2">{snapshot.member?.flags.exportData && <button className={secondary} onClick={download}><Download size={14} />CSV</button>}<button className={secondary} onClick={() => window.print()}>打印</button></div></div>
    <p className="mt-4 text-sm">经营收入 {formatNzd(totals.income)} · 经营支出 {formatNzd(totals.expense)} · 差额 {formatNzd(totals.operatingResult)}</p>
    {rows.map(([label, value]) => <div key={label} className="flex justify-between border-b py-3 text-sm"><span>{label}</span><b>{formatNzd(value)}</b></div>)}
    <p className="mt-4 text-xs leading-5 text-slate-500">财年起始月：{snapshot.settings.fyMonth ?? "未设置"}。GST：{snapshot.settings.registered ? "已登记" : "未登记"}。税率：{snapshot.settings.rate == null ? "未配置" : snapshot.settings.rate}。历史报销分类单独列示，避免和付款后的费用重复计算。</p>
    {snapshot.member?.flags.exportData && <button className={secondary + " mt-4"} onClick={() => {
      const blob = new Blob([JSON.stringify({ exportedAt: snapshot.today, ledger: snapshot.ledger, reimbursements: snapshot.reimbursements, shareholders: snapshot.shareholders, movements: snapshot.movements, documents: snapshot.documents, audit: snapshot.audit, chart: snapshot.chart, settings: snapshot.settings }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = "aspire-handover.json"; link.click(); URL.revokeObjectURL(url);
    }}>导出移交清单</button>}
  </section>;
}

function Members({ snapshot, pending, run }: PanelProps) {
  const [selected, setSelected] = useState(snapshot.members[0]?.userId || "");
  const person = snapshot.members.find((item) => item.userId === selected);
  return <div className="space-y-3">
    <section className={card}>{snapshot.members.map((item) => <button key={item.userId} className="flex w-full items-center justify-between border-b p-4 text-left" onClick={() => setSelected(item.userId)}><span><b>{item.fullName}</b><span className="mt-1 block text-xs text-slate-500">{item.email} · {ROLE_LABELS[item.role] || item.role}</span></span><Status value={item.status} /></button>)}</section>
    {person?.status === "pending" && <form className={card + " space-y-2 p-4"} onSubmit={(event) => { event.preventDefault(); const role = String(new FormData(event.currentTarget).get("role")); run(() => actions.reviewApplication(person.userId, "approved", role)); }}><h2 className="font-bold">审核 {person.fullName}</h2><select name="role" className={field}>{ASPIRE_ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}</select><p className="text-xs text-slate-500">开通时使用角色预设。付款权限不会自动打开，股东身份也不会带来审批权。</p><div className="flex gap-2"><button className={primary} disabled={pending}>通过</button><button type="button" className={secondary} disabled={pending} onClick={() => run(() => actions.reviewApplication(person.userId, "rejected", "member"))}>拒绝</button></div></form>}
    {person && person.status !== "pending" && <form className={card + " space-y-2 p-4"} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      run(() => actions.setAccess({
        userId: person.userId, role: String(form.get("role")), disabled: form.get("disabled") === "on",
        manage: form.get("manage") === "on", approve: form.get("approve") === "on", record: form.get("record") === "on",
        pay: form.get("pay") === "on", submit: form.get("submit") === "on", exportData: form.get("export") === "on", reason: String(form.get("reason") || ""),
      }));
    }}>
      <h2 className="font-bold">调整 {person.fullName}</h2>
      <select name="role" className={field} defaultValue={(ASPIRE_ROLES as readonly string[]).includes(person.role) ? person.role : "member"}>{ASPIRE_ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}</select>
      {[["manage", "账号管理", person.flags.manageAccounts], ["approve", "财务审批", person.flags.approveFinance], ["record", "财务录入", person.flags.record], ["pay", "银行付款", person.flags.pay], ["submit", "提交报销", person.flags.submit], ["export", "导出", person.flags.exportData]].map(([name, label, checked]) => <label key={String(name)} className="flex gap-2 text-sm"><input name={String(name)} type="checkbox" defaultChecked={checked === true} />{label}</label>)}
      <label className="flex gap-2 text-sm"><input name="disabled" type="checkbox" defaultChecked={!!person.disabledAt} />停用</label>
      <textarea name="reason" required minLength={2} className={field} placeholder="变更原因，会写入审计日志" />
      <button className={primary} disabled={pending}>保存权限</button>
    </form>}
  </div>;
}

function Audit({ snapshot }: { snapshot: AspireSnapshot }) {
  return <section className={card}>{snapshot.audit.length ? snapshot.audit.map((row) => <div key={row.id} className="border-b p-4 text-sm"><b>{row.action}</b><p className="text-xs text-slate-500">{row.createdAt} · {nameOf(snapshot.members, row.actorId)} · {row.entity} {row.entityId || ""}</p></div>) : <Empty title="还没有审计记录" body="审批、权限和财务变更会由数据库写入这里。" />}</section>;
}

function SettingsPanel({ snapshot, pending, run }: PanelProps) {
  const can = !!snapshot.member?.flags.manageAccounts;
  return <div className="space-y-3">
    <form className={card + " space-y-3 p-4"} onSubmit={(event) => {
      event.preventDefault();
      if (!can) return;
      const form = new FormData(event.currentTarget);
      const rate = String(form.get("rate") || "").trim();
      const fy = String(form.get("fy") || "").trim();
      run(() => actions.saveSettings({ registered: form.get("registered") === "on", effective: empty(form.get("effective")), rate: rate ? Number(rate) : null, fyMonth: fy ? Number(fy) : null }));
    }}>
      <h2 className="font-bold">GST 与财年</h2>
      <p className="text-xs text-slate-500">未登记时不能按含税入账。税率必须手工填写，页面不会预填。</p>
      <label className="flex gap-2 text-sm"><input name="registered" type="checkbox" defaultChecked={snapshot.settings.registered} disabled={!can} />已登记 GST</label>
      <input name="effective" type="date" defaultValue={snapshot.settings.effectiveOn || ""} className={field} disabled={!can} />
      <input name="rate" inputMode="decimal" placeholder="税率，例如由会计师确认后填写" defaultValue={snapshot.settings.rate ?? ""} className={field} disabled={!can} />
      <input name="fy" inputMode="numeric" placeholder="财年起始月 1-12，留空表示未设置" defaultValue={snapshot.settings.fyMonth ?? ""} className={field} disabled={!can} />
      {can && <button className={primary} disabled={pending}>保存设置</button>}
    </form>
    <section className={card + " p-4"}><h2 className="font-bold">会计科目草稿</h2><p className="mt-1 text-xs text-slate-500">科目可以配置，但还没有日记账过账，也不能据此出正式报表。</p>{snapshot.chart.map((account) => <p key={account.id} className="border-b py-2 text-sm">{account.code} · {account.name} · {account.accountType}</p>)}{!snapshot.chart.length && <p className="py-4 text-sm text-slate-500">科目表尚未建立。</p>}
      {can && <form className="mt-3 grid gap-2 md:grid-cols-2" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); run(() => actions.saveChartAccount({ p_id: null, p_code: form.get("code"), p_name: form.get("name"), p_type: form.get("type"), p_parent: null, p_gst: "none", p_active: true })); }}><input name="code" required placeholder="科目编号" className={field} /><input name="name" required placeholder="科目名称" className={field} /><select name="type" className={field}><option value="asset">资产</option><option value="liability">负债</option><option value="equity">权益</option><option value="revenue">收入</option><option value="expense">费用</option></select><button className={secondary} disabled={pending}>添加科目</button></form>}
    </section>
    {(can || snapshot.member?.flags.record) && <form className={card + " grid gap-2 p-4 md:grid-cols-2"} onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); run(() => actions.saveCategory({ p_id: null, p_code: form.get("code"), p_name: form.get("name"), p_kind: form.get("kind"), p_gst: "none", p_active: true })); }}><h2 className="font-bold md:col-span-2">自定义分类</h2><input name="code" required placeholder="分类编号" className={field} /><input name="name" required placeholder="分类名称" className={field} /><select name="kind" className={field}><option value="income">收入</option><option value="expense">支出</option><option value="capital">出资</option><option value="loan">借款</option><option value="transfer">转账</option><option value="other">其他</option></select><button className={secondary} disabled={pending}>添加分类</button></form>}
    <form className={card + " space-y-2 p-4"} onSubmit={(event) => { event.preventDefault(); run(() => actions.setNotificationPref("approval", true, new FormData(event.currentTarget).get("email") === "on")); }}><h2 className="font-bold">通知</h2><label className="flex gap-2 text-sm"><input name="email" type="checkbox" />同时记录邮件偏好</label><p className="text-xs text-slate-500">站内通知已启用。邮件发送尚未接入。</p><button className={secondary} disabled={pending}>保存偏好</button></form>
    <div className="space-y-2">{snapshot.notices.map((notice) => <button key={notice.id} className={card + " block w-full p-3 text-left text-sm"} onClick={() => run(() => actions.markNotification(notice.id))}><b>{notice.title}</b><span className="mt-1 block text-slate-500">{notice.body}</span></button>)}</div>
  </div>;
}
