"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { aspireApply } from "@/app/aspire/actions";

export default function RegisterAspire() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") || "").trim();
    const name = String(form.get("name") || "").trim();
    const password = String(form.get("password") || "");
    try {
      const db = createClient();
      const { data: { user } } = await db.auth.getUser();
      if (user) {
        if (user.email?.toLowerCase() !== email.toLowerCase()) throw new Error("请先退出，再用这个邮箱申请。");
        const result = await aspireApply(name);
        if (!result.ok) throw new Error(result.message);
        setMessage(result.message || "申请已提交。");
        return;
      }
      if (password.length < 8) throw new Error("密码至少 8 位。");
      const { data, error } = await db.auth.signUp({
        email,
        password,
        options: {
          // The flag only creates a pending signup intent in the database trigger.
          // It is not an access grant.
          data: { aspire_application: true, full_name: name },
          emailRedirectTo: window.location.origin + "/login",
        },
      });
      if (error) throw error;
      if (data.session) {
        const result = await aspireApply(name);
        if (!result.ok) throw new Error(result.message);
      }
      setMessage("请查收验证邮件。验证并登录后，Henry 审核通过才能进入 Aspire。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "无法提交申请");
    } finally {
      setBusy(false);
    }
  }

  return <main className="flex min-h-screen items-center justify-center bg-[#f5f6fc] p-6">
    <form onSubmit={submit} className="erp-surface w-full max-w-md space-y-4 p-8">
      <p className="text-xs font-semibold tracking-[0.16em] text-slate-400">TANGENT ERP</p>
      <h1 className="text-2xl font-bold">申请 Aspire 账号</h1>
      <ol className="list-decimal space-y-1 pl-4 text-sm text-slate-600">
        <li>只接受 Aspire Academy Limited。</li>
        <li>提交后验证邮箱。</li>
        <li>Henry 审核并指定角色。</li>
        <li>开通后登录进入 Aspire。</li>
      </ol>
      <label className="block text-sm font-medium">实体
        <select name="entity" required className="mt-1 w-full rounded-xl border p-3"><option value="aspire">Aspire Academy Limited</option></select>
      </label>
      <label className="block text-sm font-medium">姓名
        <input name="name" required maxLength={150} className="mt-1 w-full rounded-xl border p-3" />
      </label>
      <label className="block text-sm font-medium">邮箱
        <input name="email" type="email" required className="mt-1 w-full rounded-xl border p-3" />
      </label>
      <label className="block text-sm font-medium">密码（新账号）
        <input name="password" type="password" autoComplete="new-password" className="mt-1 w-full rounded-xl border p-3" />
      </label>
      <button disabled={busy} className="w-full rounded-xl bg-indigo-600 p-3 font-semibold text-white disabled:opacity-50">提交申请</button>
      <p role="status" className="text-sm text-slate-600">{message}</p>
      <Link href="/login" className="text-sm font-semibold text-indigo-600">返回登录</Link>
    </form>
  </main>;
}
