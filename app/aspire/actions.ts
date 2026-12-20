"use server";

import { createClient as createAdminClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { hasErpAccess, normalizeAspireStatus } from "@/lib/aspire/domain";

export type ActionResult = { ok: true; message?: string; duplicateOf?: string | null } | { ok: false; message: string };

function failed(error: { message?: string } | null, fallback: string): ActionResult {
  const message = error?.message || fallback;
  if (/does not exist|schema cache|aspire_/i.test(message)) {
    return { ok: false, message: "Aspire 数据库迁移尚未应用。请先执行 supabase/migrations/20261219_aspire_rbac_and_finance.sql。" };
  }
  return { ok: false, message };
}

async function db() {
  return createClient();
}

export async function resolveHomePath(): Promise<string> {
  const supabase = await db();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return "/login";
  await supabase.rpc("aspire_claim", { p_full_name: null });
  const { data: aspire } = await supabase.from("aspire_members").select("status").eq("user_id", user.id).maybeSingle();
  const { data: members, error } = await supabase.from("erp_memberships")
    .select("business_unit_id,role").eq("user_id", user.id).in("business_unit_id", ["cus", "care", "astra"]);
  const status = normalizeAspireStatus(aspire?.status);
  if (status !== "none" && (error || !hasErpAccess(members))) return "/aspire";
  return "/";
}

export async function aspireApply(fullName: string): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_apply", { p_full_name: fullName });
  if (error) return failed(error, "申请提交失败");
  return { ok: true, message: "申请已提交。邮箱验证后，由 Henry 审核开通。" };
}

export async function reviewApplication(userId: string, decision: "approved" | "rejected", role: string): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_review_application", { p_user_id: userId, p_decision: decision, p_role: role });
  if (error) return failed(error, "审核失败");
  return { ok: true };
}

export async function setAccess(input: {
  userId: string;
  role: string;
  disabled: boolean;
  manage: boolean;
  approve: boolean;
  record: boolean;
  pay: boolean;
  submit: boolean;
  exportData: boolean;
  reason: string;
}): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_set_access", {
    p_user_id: input.userId,
    p_role: input.role,
    p_disabled: input.disabled,
    p_manage: input.manage,
    p_approve: input.approve,
    p_record: input.record,
    p_pay: input.pay,
    p_submit: input.submit,
    p_export: input.exportData,
    p_reason: input.reason,
  });
  if (error) return failed(error, "权限更新失败");
  return { ok: true };
}

export async function addTransaction(input: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_add_transaction", input);
  if (error) return failed(error, "提交失败");
  return { ok: true, message: "已提交，等待其他成员审批。" };
}

export async function updateTransaction(input: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_update_transaction", input);
  if (error) return failed(error, "更新失败");
  return { ok: true };
}

export async function decideTransaction(id: string, decision: "approved" | "rejected" | "returned", comment: string): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_decide_transaction", { p_id: id, p_decision: decision, p_comment: comment || null });
  if (error) return failed(error, "审批失败");
  return { ok: true };
}

export async function markPaid(id: string, accountId: string, paidOn: string, method: string): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_mark_paid", { p_id: id, p_account_id: accountId, p_paid_on: paidOn, p_method: method || null });
  if (error) return failed(error, "付款登记失败");
  return { ok: true };
}

export async function reverseTransaction(id: string, reason: string): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_reverse_transaction", { p_id: id, p_reason: reason });
  if (error) return failed(error, "冲销失败");
  return { ok: true, message: "冲销已提交审批，原记录在通过前保持不变。" };
}

export async function saveReimbursement(input: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_save_reimbursement", input);
  if (error) return failed(error, "报销保存失败");
  return { ok: true };
}

export async function transitionReimbursement(input: {
  id: string;
  action: string;
  comment?: string;
  paymentAccount?: string | null;
  paidOn?: string | null;
}): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_transition_reimbursement", {
    p_id: input.id,
    p_action: input.action,
    p_comment: input.comment || null,
    p_payment_account: input.paymentAccount || null,
    p_paid_on: input.paidOn || null,
  });
  if (error) return failed(error, "报销状态更新失败");
  return { ok: true };
}

export async function registerDocument(input: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await db();
  const { data, error } = await supabase.rpc("aspire_register_document", input);
  if (error) return failed(error, "凭证登记失败");
  const row = Array.isArray(data) ? data[0] as { duplicate_of?: string | null } : null;
  return { ok: true, message: row?.duplicate_of ? "已保存，并发现可能重复的发票。" : "凭证已保存。", duplicateOf: row?.duplicate_of ?? null };
}

export async function signDocument(id: string): Promise<ActionResult & { url?: string }> {
  const supabase = await db();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "需要登录" };
  const { data: member } = await supabase.from("aspire_members").select("status,disabled_at").eq("user_id", user.id).maybeSingle();
  if (member?.status !== "approved" || member.disabled_at) return { ok: false, message: "没有查看 Aspire 凭证的权限" };
  const { data: doc, error } = await supabase.from("aspire_documents").select("storage_path").eq("id", id).maybeSingle();
  if (error || !doc?.storage_path) return failed(error, "找不到凭证");
  const signed = await supabase.storage.from("aspire-documents").createSignedUrl(doc.storage_path, 60);
  if (signed.error || !signed.data?.signedUrl) return failed(signed.error, "无法生成下载链接");
  return { ok: true, url: signed.data.signedUrl };
}

export async function saveShareholder(input: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_save_shareholder", input);
  if (error) return failed(error, "股东保存失败");
  return { ok: true };
}

export async function assignMovement(id: string, shareholderId: string | null): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_assign_movement", { p_id: id, p_shareholder_id: shareholderId });
  if (error) return failed(error, "归属更新失败");
  return { ok: true };
}

export async function saveBudget(input: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_save_budget", input);
  if (error) return failed(error, "预算保存失败");
  return { ok: true };
}

export async function decideApproval(id: string, decision: "approved" | "rejected" | "returned", comment: string): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_decide_approval", { p_id: id, p_decision: decision, p_comment: comment || null });
  if (error) return failed(error, "审批失败");
  return { ok: true };
}

export async function saveBankAccount(input: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_save_bank_account", input);
  if (error) return failed(error, "账户保存失败");
  return { ok: true };
}

export async function setStatement(accountId: string, balance: number, on: string): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_set_statement", { p_account_id: accountId, p_balance: balance, p_on: on });
  if (error) return failed(error, "对账余额保存失败");
  return { ok: true };
}

export async function importBankLines(accountId: string, lines: unknown[]): Promise<ActionResult> {
  const supabase = await db();
  const { data, error } = await supabase.rpc("aspire_import_bank_lines", { p_account_id: accountId, p_lines: lines });
  if (error) return failed(error, "导入失败");
  const row = Array.isArray(data) ? data[0] as { inserted?: number; skipped?: number } : null;
  return { ok: true, message: `导入 ${row?.inserted ?? 0} 行，跳过重复或无效 ${row?.skipped ?? 0} 行。` };
}

export async function confirmMatch(lineIds: string[], ledgerIds: string[]): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_confirm_match", { p_line_ids: lineIds, p_ledger_ids: ledgerIds });
  if (error) return failed(error, "匹配失败");
  return { ok: true };
}

export async function saveRule(input: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_save_rule", input);
  if (error) return failed(error, "审批规则保存失败");
  return { ok: true };
}

export async function saveSettings(input: { registered: boolean; effective: string | null; rate: number | null; fyMonth: number | null }): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_save_settings", {
    p_registered: input.registered,
    p_effective: input.effective,
    p_rate: input.rate,
    p_fy_month: input.fyMonth,
  });
  if (error) return failed(error, "设置保存失败");
  return { ok: true };
}

export async function saveChartAccount(input: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_save_chart_account", input);
  if (error) return failed(error, "科目保存失败");
  return { ok: true };
}

export async function saveCategory(input: Record<string, unknown>): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_save_category", input);
  if (error) return failed(error, "分类保存失败");
  return { ok: true };
}

export async function markNotification(id: string): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_mark_notification", { p_id: id });
  if (error) return failed(error, "通知更新失败");
  return { ok: true };
}

async function requireAccountAdmin() {
  const supabase = await db();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { supabase, error: "需要登录" };
  const { data: member } = await supabase.from("aspire_members").select("status,disabled_at,can_manage_accounts").eq("user_id", user.id).maybeSingle();
  if (member?.status !== "approved" || member.disabled_at || member.can_manage_accounts !== true) {
    return { supabase, error: "只有主账户可以管理 Aspire 账号" };
  }
  return { supabase, error: null };
}

function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secret) return null;
  return createAdminClient(url, secret, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function findAuthUser(admin: NonNullable<ReturnType<typeof adminClient>>, email: string) {
  for (let page = 1; page <= 10; page += 1) {
    const listed = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (listed.error) throw listed.error;
    const found = listed.data.users.find((user) => user.email?.toLowerCase() === email);
    if (found) return found;
    if (listed.data.users.length < 200) return null;
  }
  return null;
}

export async function openAspireAccount(input: { fullName: string; email: string; password: string }): Promise<ActionResult> {
  const gate = await requireAccountAdmin();
  if (gate.error) return { ok: false, message: gate.error };
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  const password = input.password;
  if (fullName.length < 1) return { ok: false, message: "请填写姓名" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: "邮箱格式不正确" };
  if (password.length < 8) return { ok: false, message: "默认密码至少 8 位" };
  const admin = adminClient();
  if (!admin) return { ok: false, message: "服务器还没有配置账号开通密钥，暂时不能创建登录账号。" };
  try {
    const existing = await findAuthUser(admin, email);
    let userId = existing?.id ?? null;
    let created = false;
    let passwordSet = false;
    if (!userId) {
      const createdUser = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
      if (createdUser.error || !createdUser.data.user) return { ok: false, message: createdUser.error?.message || "创建登录账号失败" };
      userId = createdUser.data.user.id;
      created = true;
      passwordSet = true;
    } else if (!existing?.email_confirmed_at) {
      const confirmed = await admin.auth.admin.updateUserById(userId, { email_confirm: true, password });
      if (confirmed.error) return { ok: false, message: confirmed.error.message || "确认登录账号失败" };
      passwordSet = true;
    }
    const attached = await gate.supabase.rpc("aspire_attach_member", { p_user_id: userId, p_email: email, p_full_name: fullName });
    if (attached.error) return failed(attached.error, "开通失败");
    return {
      ok: true,
      message: passwordSet || created
        ? `已开通 ${email}。请把默认密码发给对方。`
        : `${email} 已有登录账号，密码没有改动。对方用原来的密码即可进入 Aspire。`,
    };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "开通失败" };
  }
}

export async function resetAspirePassword(userId: string, password: string): Promise<ActionResult> {
  const gate = await requireAccountAdmin();
  if (gate.error) return { ok: false, message: gate.error };
  if (password.length < 8) return { ok: false, message: "密码至少 8 位" };
  const { data: member } = await gate.supabase.from("aspire_members").select("email,can_manage_accounts").eq("user_id", userId).maybeSingle();
  if (!member) return { ok: false, message: "账号不存在" };
  if (member.can_manage_accounts) return { ok: false, message: "主账户请在登录页自行修改密码" };
  const admin = adminClient();
  if (!admin) return { ok: false, message: "服务器还没有配置账号开通密钥，暂时不能重设密码。" };
  const updated = await admin.auth.admin.updateUserById(userId, { password, email_confirm: true });
  if (updated.error) return { ok: false, message: updated.error.message };
  return { ok: true, message: `已重设 ${member.email} 的密码。` };
}

export async function setAspireMemberActive(userId: string, disabled: boolean, reason: string): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_set_member_active", { p_user_id: userId, p_disabled: disabled, p_reason: reason });
  if (error) return failed(error, "账号状态更新失败");
  return { ok: true, message: disabled ? "账号已停用" : "账号已恢复" };
}

export async function recordContribution(input: { date: string; shareholder: string; amount: number; kind: "capital" | "loan"; note: string }): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_record_contribution", {
    p_date: input.date,
    p_shareholder_name: input.shareholder,
    p_amount: input.amount,
    p_kind: input.kind,
    p_note: input.note,
  });
  if (error) return failed(error, "记录失败");
  return { ok: true, message: "已记入股东投入账本" };
}

export async function confirmContribution(id: string): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_confirm_contribution", { p_id: id });
  if (error) return failed(error, "确认失败");
  return { ok: true, message: "已计入股东投入" };
}

export async function setNotificationPref(kind: string, inApp: boolean, email: boolean): Promise<ActionResult> {
  const supabase = await db();
  const { error } = await supabase.rpc("aspire_set_notification_pref", { p_kind: kind, p_in_app: inApp, p_email: email });
  if (error) return failed(error, "通知偏好保存失败");
  return { ok: true, message: email ? "邮件发送尚未配置，偏好已记录。" : "通知偏好已保存。" };
}
