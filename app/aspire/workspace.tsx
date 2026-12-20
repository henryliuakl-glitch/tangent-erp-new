"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BookOpen, Building2, LogOut, Plus, Users, X } from "lucide-react";
import { signOutErp } from "@/lib/sign-out-client";
import { asMoney, formatNzd } from "@/lib/aspire/domain";
import { contributionBook, shareholderName } from "@/lib/aspire/book";
import type { AspireSnapshot } from "@/lib/aspire/snapshot";
import type { ActionResult } from "./actions";
import * as actions from "./actions";

type Tab = "book" | "members";

const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50";
const field = "mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-400";

export default function AspireWorkspace({ snapshot }: { snapshot: AspireSnapshot }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("book");
  const [pending, start] = useTransition();
  const [recording, setRecording] = useState(false);
  const member = snapshot.member;
  const canManage = !!member?.flags.manageAccounts;
  const canRecord = !!member && (member.flags.manageAccounts || member.flags.record);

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
    return <Gate title="还没有开通 Aspire" body="请把邮箱发给 Henry。开通后用该邮箱登录即可。" />;
  }
  if (member.status !== "approved" || member.disabledAt) {
    return <Gate title="账号还不能使用" body={member.disabledAt || member.status === "disabled" ? "这个账号已停用。" : "这个账号尚未开通。请联系 Henry。"} />;
  }

  return <div className="min-h-screen bg-[#f5f6fc] text-slate-900">
    <aside className="erp-sidebar">
      <div className="erp-sidebar-brand">
        <div className="erp-brand-icon"><img src="/favicon.svg" alt="" width={27} height={27} /></div>
        <div><div className="erp-brand-name">tangent<span className="text-[#5555f4]">.</span></div><div className="erp-brand-subtitle">OPERATIONS</div></div>
      </div>
      <div className="erp-sidebar-switch"><div className="erp-fixed-entity gap-2"><Building2 size={16} className="shrink-0 text-indigo-600" /><span className="truncate">Aspire Academy Limited</span></div></div>
      <nav className="erp-sidebar-nav" aria-label="功能模块">
        <button className={"erp-nav-link " + (tab === "book" ? "erp-nav-link-active" : "")} onClick={() => setTab("book")}><BookOpen className="h-[18px] w-[18px]" /><span>投入账本</span></button>
        {canManage && <button className={"erp-nav-link " + (tab === "members" ? "erp-nav-link-active" : "")} onClick={() => setTab("members")}><Users className="h-[18px] w-[18px]" /><span>账号</span></button>}
      </nav>
      <div className="erp-sidebar-footer">
        {snapshot.canOpenErp && <Link href="/" className="erp-nav-link"><Building2 size={18} />返回 ERP</Link>}
        <button className="erp-nav-link erp-signout" onClick={() => void signOutErp()}><LogOut size={18} />退出登录</button>
      </div>
    </aside>

    <div className="px-3 pt-3 md:hidden">
      <div className="erp-surface flex items-center justify-between px-3 py-2">
        <div className="flex items-center gap-2"><img src="/favicon.svg" alt="" width={22} height={22} /><b>Aspire</b></div>
        <button aria-label="退出登录" onClick={() => void signOutErp()}><LogOut size={16} /></button>
      </div>
      <div className="flex gap-2 py-2">
        <button onClick={() => setTab("book")} className={"rounded-lg px-3 py-2 text-xs font-semibold " + (tab === "book" ? "bg-indigo-600 text-white" : "bg-white text-slate-600")}>投入账本</button>
        {canManage && <button onClick={() => setTab("members")} className={"rounded-lg px-3 py-2 text-xs font-semibold " + (tab === "members" ? "bg-indigo-600 text-white" : "bg-white text-slate-600")}>账号</button>}
      </div>
    </div>

    <main>
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-5 md:px-6">
        {snapshot.warning && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">{snapshot.warning}</p>}
        {tab === "book" && <Book snapshot={snapshot} canRecord={canRecord} canManage={canManage} pending={pending} onRecord={() => setRecording(true)} run={run} />}
        {tab === "members" && canManage && <Members snapshot={snapshot} pending={pending} run={run} />}
      </div>
    </main>

    {recording && <RecordDialog snapshot={snapshot} pending={pending} onClose={() => setRecording(false)} run={run} />}
  </div>;
}

function Gate({ title, body }: { title: string; body: string }) {
  return <main className="mx-auto flex min-h-screen max-w-lg items-center p-6">
    <section className="erp-surface w-full p-8">
      <p className="text-xs font-semibold tracking-[0.16em] text-slate-400">ASPIRE ACADEMY LIMITED</p>
      <h1 className="mt-2 text-2xl font-bold">{title}</h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">{body}</p>
      <button className={secondary + " mt-6"} onClick={() => void signOutErp()}>退出登录</button>
    </section>
  </main>;
}

function Book({ snapshot, canRecord, canManage, pending, onRecord, run }: {
  snapshot: AspireSnapshot;
  canRecord: boolean;
  canManage: boolean;
  pending: boolean;
  onRecord: () => void;
  run: (action: () => Promise<ActionResult>, done?: () => void) => void;
}) {
  const book = useMemo(() => contributionBook(snapshot.ledger, snapshot.shareholders), [snapshot.ledger, snapshot.shareholders]);
  const max = Math.max(1, ...book.rows.map((row) => row.invested));
  return <div className="space-y-4">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-xs font-semibold tracking-[0.16em] text-slate-400">开业前</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">股东投入</h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">这里只记每位股东投入了多少钱。出资和借款分开，避免把借款算成出资。</p>
      </div>
      {canRecord && <button className={primary} onClick={onRecord}><Plus size={16} />记一笔</button>}
    </header>

    <section className="erp-surface p-6">
      <p className="text-sm text-slate-500">已确认出资合计</p>
      <p className="mt-2 text-4xl font-bold tabular-nums tracking-tight">{formatNzd(book.invested)}</p>
      {book.loan !== 0 && <p className="mt-2 text-sm text-slate-500">另有股东借款净额 {formatNzd(book.loan)}，不计入上面的出资合计。</p>}
    </section>

    <section className="erp-surface overflow-hidden">
      <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold">各股东投入</h2></div>
      {book.rows.length ? <ul>{book.rows.map((row) => <li key={row.key} className="border-b border-slate-100 px-5 py-4 last:border-0">
        <div className="flex items-baseline justify-between gap-4">
          <span className="font-medium">{row.name}</span>
          <span className="text-lg font-semibold tabular-nums">{formatNzd(row.invested)}</span>
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.max(4, (row.invested / max) * 100)}%` }} /></div>
        {row.loan !== 0 && <p className="mt-2 text-xs text-slate-500">借款净额 {formatNzd(row.loan)}</p>}
      </li>)}</ul> : <p className="px-5 py-12 text-center text-sm text-slate-500">还没有股东投入。记下第一笔后，这里会按人汇总。</p>}
    </section>

    {book.pending.length > 0 && <section className="erp-surface overflow-hidden">
      <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold">待确认的旧记录</h2><p className="mt-1 text-xs text-slate-500">这些是以前提交、还没计入合计的记录。</p></div>
      <ul>{book.pending.map((entry) => <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 last:border-0">
        <div><p className="font-medium">{shareholderName(entry, snapshot.shareholders)}</p><p className="text-xs text-slate-500">{entry.date} · {entry.kind === "loan" ? "借款" : "出资"} · {formatNzd(entry.amount)}</p></div>
        {canManage && <button className={secondary} disabled={pending} onClick={() => run(() => actions.confirmContribution(entry.id))}>确认计入</button>}
      </li>)}</ul>
    </section>}

    <section className="erp-surface overflow-hidden">
      <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold">投入明细</h2></div>
      {book.confirmed.length ? <ul>{book.confirmed.map((entry) => <li key={entry.id} className="grid grid-cols-[1fr_auto] gap-3 border-b border-slate-100 px-5 py-4 last:border-0">
        <div>
          <p className="font-medium">{shareholderName(entry, snapshot.shareholders)}</p>
          <p className="mt-1 text-xs text-slate-500">{entry.date} · {entry.kind === "loan" ? "借款" : entry.kind === "loan_repayment" ? "偿还借款" : "出资"}{entry.description ? ` · ${entry.description}` : ""}</p>
        </div>
        <p className="font-semibold tabular-nums">{formatNzd(entry.amount)}</p>
      </li>)}</ul> : <p className="px-5 py-12 text-center text-sm text-slate-500">明细会显示在这里。</p>}
    </section>
  </div>;
}

function RecordDialog({ snapshot, pending, onClose, run }: {
  snapshot: AspireSnapshot;
  pending: boolean;
  onClose: () => void;
  run: (action: () => Promise<ActionResult>, done?: () => void) => void;
}) {
  const names = [...new Set([
    ...snapshot.shareholders.map((item) => item.name),
    ...snapshot.ledger.map((item) => item.counterparty).filter(Boolean),
  ])];
  return <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-6" onClick={onClose}>
    <form className="w-full max-w-md space-y-4 rounded-t-2xl bg-white p-6 sm:rounded-2xl" onClick={(event) => event.stopPropagation()} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      run(() => actions.recordContribution({
        date: String(form.get("date")),
        shareholder: String(form.get("shareholder") || ""),
        amount: asMoney(form.get("amount")),
        kind: form.get("kind") === "loan" ? "loan" : "capital",
        note: String(form.get("note") || ""),
      }), onClose);
    }}>
      <div className="flex items-start justify-between"><div><h2 className="text-xl font-bold">记一笔投入</h2><p className="mt-1 text-sm text-slate-500">保存后立即计入该股东的合计。</p></div><button type="button" aria-label="关闭" onClick={onClose}><X size={18} /></button></div>
      <label className="block text-sm font-medium">股东<input name="shareholder" required list="aspire-shareholders" className={field} placeholder="股东姓名" /><datalist id="aspire-shareholders">{names.map((name) => <option key={name} value={name} />)}</datalist></label>
      <label className="block text-sm font-medium">金额 NZD<input name="amount" type="number" min="0.01" step="0.01" required className={field} /></label>
      <label className="block text-sm font-medium">日期<input name="date" type="date" required defaultValue={snapshot.today} className={field} /></label>
      <label className="block text-sm font-medium">类型<select name="kind" className={field} defaultValue="capital"><option value="capital">出资</option><option value="loan">借款</option></select></label>
      <label className="block text-sm font-medium">备注<input name="note" className={field} placeholder="可选" /></label>
      <button className={primary + " w-full"} disabled={pending}>保存</button>
    </form>
  </div>;
}

function Members({ snapshot, pending, run }: {
  snapshot: AspireSnapshot;
  pending: boolean;
  run: (action: () => Promise<ActionResult>, done?: () => void) => void;
}) {
  return <div className="space-y-4">
    <header>
      <p className="text-xs font-semibold tracking-[0.16em] text-slate-400">主账户</p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">开通账号</h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">股东把邮箱发给你。在这里开通，并设置默认密码。对方就可以登录 Aspire。</p>
    </header>
    <form className="erp-surface grid gap-3 p-5 md:grid-cols-2" onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = new FormData(form);
      run(() => actions.openAspireAccount({
        fullName: String(data.get("name") || ""),
        email: String(data.get("email") || ""),
        password: String(data.get("password") || ""),
      }), () => form.reset());
    }}>
      <label className="text-sm font-medium">姓名<input name="name" required className={field} /></label>
      <label className="text-sm font-medium">邮箱<input name="email" type="email" required className={field} /></label>
      <label className="text-sm font-medium md:col-span-2">默认密码<input name="password" type="text" required minLength={8} className={field} autoComplete="off" /></label>
      <button className={primary + " md:col-span-2"} disabled={pending}>开通账号</button>
    </form>
    <section className="erp-surface overflow-hidden">
      {snapshot.members.map((person) => <article key={person.userId} className="border-b border-slate-100 px-5 py-4 last:border-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="font-medium">{person.fullName || person.email}</p><p className="text-xs text-slate-500">{person.email} · {person.flags.manageAccounts ? "主账户" : person.disabledAt || person.status === "disabled" ? "已停用" : person.status === "approved" ? "已开通" : "未开通"}</p></div>
          {!person.flags.manageAccounts && <div className="flex flex-wrap gap-2">
            <button className={secondary} disabled={pending} onClick={() => {
              const password = window.prompt(`为 ${person.email} 设置新密码，至少 8 位`);
              if (password) run(() => actions.resetAspirePassword(person.userId, password));
            }}>重设密码</button>
            <button className={secondary} disabled={pending} onClick={() => run(() => actions.setAspireMemberActive(person.userId, !(person.disabledAt || person.status === "disabled"), person.disabledAt || person.status === "disabled" ? "恢复使用" : "停用账号"))}>{person.disabledAt || person.status === "disabled" ? "恢复" : "停用"}</button>
          </div>}
        </div>
      </article>)}
    </section>
  </div>;
}
