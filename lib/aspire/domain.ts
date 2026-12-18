/**
 * Pure rules for Aspire Academy Limited.
 * Database functions enforce the same decisions. Nothing here grants access
 * from user_metadata, a cookie, or a client-supplied role.
 */

export const ASPIRE_ROLES = [
  "account_admin",
  "finance_approver",
  "finance_operator",
  "member",
  "viewer",
  "accountant",
] as const;

export type AspireRole = (typeof ASPIRE_ROLES)[number];

export type Flags = {
  manageAccounts: boolean;
  approveFinance: boolean;
  record: boolean;
  pay: boolean;
  submit: boolean;
  exportData: boolean;
};

export type AspireStatus = "none" | "pending" | "approved" | "rejected" | "disabled";

export type GstTreatment = "inclusive" | "exclusive" | "zero_rated" | "exempt" | "none";

export const GST_TREATMENTS: GstTreatment[] = ["none", "exclusive", "inclusive", "zero_rated", "exempt"];

export const LEDGER_KINDS = [
  "income",
  "expense",
  "capital",
  "loan",
  "loan_repayment",
  "dividend",
  "transfer",
] as const;

export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const REIMBURSEMENT_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "approved",
  "paid",
  "reconciled",
  "rejected",
  "returned",
  "cancelled",
] as const;

export type ReimbursementStatus = (typeof REIMBURSEMENT_STATUSES)[number];

export type ReimbursementAction =
  | "submit"
  | "review"
  | "approve"
  | "reject"
  | "return"
  | "cancel"
  | "pay"
  | "reconcile";

export const FUNDING_TYPES = [
  "share_capital",
  "shareholder_loan",
  "reimbursement_payable",
  "dividend",
  "loan_repayment",
] as const;

export type FundingType = (typeof FUNDING_TYPES)[number];

export const DOCUMENT_MIME = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

const ROLE_SET = new Set<string>(ASPIRE_ROLES);

export function isAspireRole(value: string): value is AspireRole {
  return ROLE_SET.has(value);
}

/** Role presets never include bank-payment authority. */
export function flagsForRole(role: AspireRole): Flags {
  return {
    manageAccounts: role === "account_admin",
    approveFinance: role === "finance_approver",
    record: role === "finance_operator",
    pay: false,
    submit: role === "account_admin" || role === "finance_approver" || role === "finance_operator" || role === "member",
    exportData: role === "account_admin" || role === "finance_approver" || role === "finance_operator" || role === "accountant",
  };
}

export function normalizeAspireStatus(value: string | null | undefined): AspireStatus {
  if (value === "approved" || value === "pending" || value === "rejected" || value === "disabled") return value;
  if (!value) return "none";
  return "pending";
}

export type MembershipRef = { business_unit_id: string; role: string };

/** Same entity gate the ERP middleware already uses for CuS, Astra and Care. */
export function hasErpAccess(rows: MembershipRef[] | null | undefined): boolean {
  return !!rows?.some((row) =>
    (row.business_unit_id === "cus" && row.role === "owner")
    || row.business_unit_id === "astra"
    || row.business_unit_id === "care",
  );
}

export type AspireGate =
  | { type: "continue" }
  | { type: "allow" }
  | { type: "redirect"; pathname: "/aspire" };

/**
 * Aspire-only people stay inside /aspire.
 * A pending, rejected or disabled account is not an ERP pass.
 * Callers must pass status loaded from aspire_members, never from metadata or cookies.
 */
export function decideAspireGate(input: {
  pathname: string;
  aspireStatus: AspireStatus;
  hasErpAccess: boolean;
}): AspireGate {
  const aspirePath = input.pathname === "/aspire" || input.pathname.startsWith("/aspire/");
  if (aspirePath) return { type: "allow" };
  if (input.aspireStatus !== "none" && !input.hasErpAccess) return { type: "redirect", pathname: "/aspire" };
  return { type: "continue" };
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function asMoney(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return 0;
  return roundMoney(number);
}

export type GstInput = {
  registered: boolean;
  rate: number | null;
  effectiveOn: string | null;
  date: string;
  treatment: GstTreatment;
  amount: number;
};

export function gstAmount(input: GstInput): { ok: true; gst: number } | { ok: false; message: string } {
  if (input.treatment === "none" || input.treatment === "exempt" || input.treatment === "zero_rated") {
    return { ok: true, gst: 0 };
  }
  if (!input.registered) return { ok: false, message: "公司未登记 GST，不能按含税或不含税入账。" };
  if (input.rate == null || !Number.isFinite(input.rate) || input.rate < 0 || input.rate >= 1) {
    return { ok: false, message: "GST 税率尚未配置。" };
  }
  if (input.effectiveOn && input.date < input.effectiveOn) {
    return { ok: false, message: "交易日期早于 GST 生效日。" };
  }
  if (input.treatment === "inclusive") {
    return { ok: true, gst: roundMoney(input.amount - input.amount / (1 + input.rate)) };
  }
  return { ok: true, gst: roundMoney(input.amount * input.rate) };
}

export type LedgerSnapshot = {
  id?: string;
  date: string;
  kind: string;
  amount: number;
  status: string;
  voidedAt?: string | null;
  reversalOf?: string | null;
  paymentStatus?: string | null;
  sourceReimbursementId?: string | null;
};

export function countsAsOperating(row: LedgerSnapshot): boolean {
  if (row.status !== "approved" || row.voidedAt || row.reversalOf) return false;
  return row.kind === "income" || row.kind === "expense";
}

export type OperatingTotals = {
  income: number;
  expense: number;
  capital: number;
  loan: number;
  loanRepayment: number;
  dividend: number;
  transfer: number;
  legacyReimbursement: number;
  operatingResult: number;
};

export function operatingTotals(rows: LedgerSnapshot[]): OperatingTotals {
  const totals: OperatingTotals = {
    income: 0, expense: 0, capital: 0, loan: 0, loanRepayment: 0, dividend: 0, transfer: 0, legacyReimbursement: 0, operatingResult: 0,
  };
  for (const row of rows) {
    if (row.status !== "approved" || row.voidedAt || row.reversalOf) continue;
    const amount = asMoney(row.amount);
    if (row.kind === "income") totals.income = roundMoney(totals.income + amount);
    else if (row.kind === "expense") totals.expense = roundMoney(totals.expense + amount);
    else if (row.kind === "capital") totals.capital = roundMoney(totals.capital + amount);
    else if (row.kind === "loan") totals.loan = roundMoney(totals.loan + amount);
    else if (row.kind === "loan_repayment") totals.loanRepayment = roundMoney(totals.loanRepayment + amount);
    else if (row.kind === "dividend") totals.dividend = roundMoney(totals.dividend + amount);
    else if (row.kind === "transfer") totals.transfer = roundMoney(totals.transfer + amount);
    else if (row.kind === "reimbursement") totals.legacyReimbursement = roundMoney(totals.legacyReimbursement + amount);
  }
  totals.operatingResult = roundMoney(totals.income - totals.expense);
  return totals;
}

export function inDateRange(date: string, from?: string, to?: string): boolean {
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

export function monthKey(date: string): string {
  return date.slice(0, 7);
}

export function aucklandToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Pacific/Auckland",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export type MonthPoint = { month: string; income: number; expense: number };

export function monthlyTrend(rows: LedgerSnapshot[]): MonthPoint[] {
  const map = new Map<string, MonthPoint>();
  for (const row of rows) {
    if (!countsAsOperating(row)) continue;
    const key = monthKey(row.date);
    const point = map.get(key) ?? { month: key, income: 0, expense: 0 };
    if (row.kind === "income") point.income = roundMoney(point.income + row.amount);
    if (row.kind === "expense") point.expense = roundMoney(point.expense + row.amount);
    map.set(key, point);
  }
  return [...map.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function previousWindow(from: string, to: string): { from: string; to: string } | null {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  const [year, month, day] = from.split("-").map(Number);
  const [endYear, endMonth, endDay] = to.split("-").map(Number);
  const monthEnd = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
  if (day === 1 && endDay === monthEnd && year === endYear && month === endMonth) {
    return {
      from: new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10),
      to: new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10),
    };
  }
  const days = Math.round((end - start) / 86400000) + 1;
  const prevEnd = start - 86400000;
  const prevStart = prevEnd - (days - 1) * 86400000;
  const format = (value: number) => new Date(value).toISOString().slice(0, 10);
  return { from: format(prevStart), to: format(prevEnd) };
}

export function ratioChange(current: number, previous: number): { comparable: boolean; ratio: number | null } {
  if (previous === 0) return { comparable: false, ratio: null };
  return { comparable: true, ratio: roundMoney((current - previous) / Math.abs(previous)) };
}

export type CapitalPosition = {
  agreed: number | null;
  contributed: number;
  remaining: number | null;
  excess: number;
  autoReclassifiedAsLoan: 0;
};

export function capitalPosition(agreed: number | null, contributed: number): CapitalPosition {
  if (agreed == null) {
    return { agreed: null, contributed: roundMoney(contributed), remaining: null, excess: 0, autoReclassifiedAsLoan: 0 };
  }
  const delta = roundMoney(contributed - agreed);
  return {
    agreed: roundMoney(agreed),
    contributed: roundMoney(contributed),
    remaining: delta < 0 ? roundMoney(-delta) : 0,
    excess: delta > 0 ? delta : 0,
    autoReclassifiedAsLoan: 0,
  };
}

export function canReview(actorId: string, authorId: string, canApprove: boolean): boolean {
  return canApprove && actorId.length > 0 && actorId !== authorId;
}

export function transitionReimbursement(input: {
  status: ReimbursementStatus;
  action: ReimbursementAction;
  actorId: string;
  applicantId: string;
  flags: Flags;
}): { ok: true; status: ReimbursementStatus } | { ok: false; message: string } {
  const { status, action, actorId, applicantId, flags } = input;
  const applicant = actorId === applicantId;
  const approver = canReview(actorId, applicantId, flags.approveFinance);
  if (action === "submit" && (status === "draft" || status === "returned") && applicant && flags.submit) {
    return { ok: true, status: "submitted" };
  }
  if (action === "cancel" && (status === "draft" || status === "submitted" || status === "returned") && applicant) {
    return { ok: true, status: "cancelled" };
  }
  if (action === "review" && status === "submitted" && approver) return { ok: true, status: "under_review" };
  if (action === "approve" && status === "under_review" && approver) return { ok: true, status: "approved" };
  if (action === "reject" && (status === "submitted" || status === "under_review") && approver) return { ok: true, status: "rejected" };
  if (action === "return" && status === "under_review" && approver) return { ok: true, status: "returned" };
  if (action === "pay" && status === "approved" && flags.pay) return { ok: true, status: "paid" };
  if (action === "reconcile" && status === "paid" && (flags.record || flags.pay)) return { ok: true, status: "reconciled" };
  if ((action === "approve" || action === "reject" || action === "return" || action === "review") && applicant) {
    return { ok: false, message: "申请人不能审核自己的报销。" };
  }
  return { ok: false, message: "当前状态不能执行该操作。" };
}

export type Movement = {
  shareholderId: string | null;
  type: FundingType | "personal_advance";
  direction: "increase" | "decrease";
  amount: number;
};

export function netMovement(rows: Movement[], shareholderId: string | null, type: Movement["type"]): number {
  return roundMoney(rows.reduce((sum, row) => {
    if (row.shareholderId !== shareholderId || row.type !== type) return sum;
    return sum + (row.direction === "increase" ? row.amount : -row.amount);
  }, 0));
}

export function loanBalance(rows: Movement[], shareholderId: string | null): number {
  return roundMoney(netMovement(rows, shareholderId, "shareholder_loan") - netMovement(rows, shareholderId, "loan_repayment"));
}

export type BudgetInput = { planned: number | null; actual: number };

export function budgetVariance(input: BudgetInput): { variance: number | null; over: boolean } {
  if (input.planned == null) return { variance: null, over: false };
  const variance = roundMoney(input.planned - input.actual);
  return { variance, over: input.actual > input.planned };
}

export function sumsMatch(left: number[], right: number[]): boolean {
  const a = roundMoney(left.reduce((sum, value) => sum + value, 0));
  const b = roundMoney(right.reduce((sum, value) => sum + value, 0));
  return a === b && a > 0;
}

export type ParsedBankLine = {
  date: string;
  amount: number;
  direction: "in" | "out";
  description: string;
  reference: string;
};

function parseAmount(value: string): number | null {
  const cleaned = value.trim().replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const negative = /^\(.*\)$/.test(cleaned) || cleaned.startsWith("-");
  const number = Number(cleaned.replace(/[()]/g, ""));
  if (!Number.isFinite(number)) return null;
  return roundMoney(Math.abs(number) * (negative ? -1 : 1));
}

export function parseBankCsv(text: string): { rows: ParsedBankLine[]; errors: string[] } {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return { rows: [], errors: ["CSV 是空的。"] };
  const headers = splitCsvLine(lines[0]).map((cell) => cell.trim().toLowerCase());
  const index = (...names: string[]) => names.map((name) => headers.indexOf(name)).find((value) => value >= 0) ?? -1;
  const dateIndex = index("date", "transaction date", "交易日期");
  const amountIndex = index("amount", "金额");
  const debitIndex = index("debit", "支出");
  const creditIndex = index("credit", "收入");
  const descriptionIndex = index("description", "memo", "narrative", "摘要", "说明");
  const referenceIndex = index("reference", "ref", "参考号");
  if (dateIndex < 0 || (amountIndex < 0 && debitIndex < 0 && creditIndex < 0)) {
    return { rows: [], errors: ["需要日期列，以及金额列或借方/贷方列。"] };
  }
  const rows: ParsedBankLine[] = [];
  const errors: string[] = [];
  lines.slice(1).forEach((line, offset) => {
    const cells = splitCsvLine(line);
    const date = (cells[dateIndex] || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      errors.push(`第 ${offset + 2} 行日期须为 YYYY-MM-DD。`);
      return;
    }
    let signed: number | null = null;
    if (amountIndex >= 0) signed = parseAmount(cells[amountIndex] || "");
    else {
      const debit = parseAmount(cells[debitIndex] || "") ?? 0;
      const credit = parseAmount(cells[creditIndex] || "") ?? 0;
      signed = roundMoney(Math.abs(credit) - Math.abs(debit));
    }
    if (signed == null || signed === 0) {
      errors.push(`第 ${offset + 2} 行金额无效。`);
      return;
    }
    rows.push({
      date,
      amount: roundMoney(Math.abs(signed)),
      direction: signed > 0 ? "in" : "out",
      description: descriptionIndex >= 0 ? (cells[descriptionIndex] || "").trim() : "",
      reference: referenceIndex >= 0 ? (cells[referenceIndex] || "").trim() : "",
    });
  });
  return { rows, errors };
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"' && line[i + 1] === '"') {
      current += '"';
      i += 1;
    } else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) {
      cells.push(current);
      current = "";
    } else current += char;
  }
  cells.push(current);
  return cells;
}

export function suggestBankMatches(input: {
  lines: { id: string; date: string; amount: number; direction: "in" | "out" }[];
  entries: { id: string; date: string; amount: number; kind: string }[];
}): { lineId: string; entryId: string }[] {
  const used = new Set<string>();
  const suggestions: { lineId: string; entryId: string }[] = [];
  for (const line of input.lines) {
    const match = input.entries.find((entry) => {
      if (used.has(entry.id)) return false;
      if (asMoney(entry.amount) !== asMoney(line.amount)) return false;
      const expenseLike = entry.kind === "expense" || entry.kind === "dividend" || entry.kind === "loan_repayment";
      const incomeLike = entry.kind === "income" || entry.kind === "capital" || entry.kind === "loan";
      if (line.direction === "out" && !expenseLike) return false;
      if (line.direction === "in" && !incomeLike) return false;
      const distance = Math.abs(Date.parse(`${line.date}T00:00:00Z`) - Date.parse(`${entry.date}T00:00:00Z`));
      return Number.isFinite(distance) && distance <= 3 * 86400000;
    });
    if (!match) continue;
    used.add(match.id);
    suggestions.push({ lineId: line.id, entryId: match.id });
  }
  return suggestions;
}

export function documentStoragePath(userId: string, fileId: string, fileName: string): string {
  const safe = fileName.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "file";
  return `${userId}/${fileId}/${safe}`;
}

export function isSafeDocumentPath(userId: string, path: string): boolean {
  if (path.includes("..") || path.includes("\\") || path.startsWith("/")) return false;
  const parts = path.split("/");
  if (parts.length !== 3 || parts[0] !== userId) return false;
  return /^[0-9a-f-]{36}$/i.test(parts[1]) && /^[A-Za-z0-9._-]{1,120}$/.test(parts[2]);
}

export function isAllowedDocument(mime: string, size: number): boolean {
  return (DOCUMENT_MIME as readonly string[]).includes(mime) && size > 0 && size <= DOCUMENT_MAX_BYTES;
}

export function csvCell(value: unknown): string {
  const text = String(value ?? "").replaceAll('"', '""');
  const guarded = /^[=+@\-\t\r\n]/.test(text) ? `'${text}` : text;
  return `"${guarded}"`;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
}

export type ApprovalRule = {
  subject: string;
  mode: "single" | "any" | "all";
  minAmount: number | null;
  approverIds: string[];
  blockSelf: boolean;
  active: boolean;
};

export function selectApprovalRule(rules: ApprovalRule[], subject: string, amount: number): ApprovalRule | null {
  const applicable = rules
    .filter((rule) => rule.active && rule.subject === subject && (rule.minAmount == null || amount >= rule.minAmount))
    .sort((a, b) => (b.minAmount ?? -1) - (a.minAmount ?? -1));
  return applicable[0] ?? null;
}

export function approvalComplete(input: {
  rule: ApprovalRule | null;
  approverId: string;
  authorId: string;
  approvals: string[];
}): { ok: true; done: boolean } | { ok: false; message: string } {
  const rule = input.rule;
  const blockSelf = rule ? rule.blockSelf || rule.subject === "reimbursement" : true;
  if (blockSelf && input.approverId === input.authorId) return { ok: false, message: "不能审核自己提交的记录。" };
  if (rule && rule.approverIds.length > 0 && !rule.approverIds.includes(input.approverId)) {
    return { ok: false, message: "你不在该事项的指定审批人中。" };
  }
  const approvals = [...new Set([...input.approvals, input.approverId])];
  if (!rule || rule.mode === "single" || rule.mode === "any") return { ok: true, done: true };
  const required = rule.approverIds;
  if (required.length === 0) return { ok: false, message: "多人审批需要先指定审批人。" };
  return { ok: true, done: required.every((id) => approvals.includes(id)) };
}

export function duplicateInvoice(input: {
  invoiceNumber: string;
  supplier: string;
  amount: number;
  existing: { id: string; invoiceNumber: string; supplier: string; amount: number }[];
}): string | null {
  const number = input.invoiceNumber.trim().toLowerCase();
  const supplier = input.supplier.trim().toLowerCase();
  if (!number) return null;
  const found = input.existing.find((row) =>
    row.invoiceNumber.trim().toLowerCase() === number
    && row.supplier.trim().toLowerCase() === supplier
    && asMoney(row.amount) === asMoney(input.amount),
  );
  return found?.id ?? null;
}

export const KIND_LABELS: Record<string, string> = {
  income: "收入",
  expense: "支出",
  capital: "股东出资",
  loan: "股东借款",
  loan_repayment: "借款偿还",
  dividend: "股息",
  transfer: "内部转账",
  reimbursement: "历史报销",
};

export const ROLE_LABELS: Record<string, string> = {
  account_admin: "账号管理员",
  finance_approver: "财务审批",
  finance_operator: "财务录入",
  member: "普通成员",
  viewer: "只读成员",
  accountant: "会计师",
  reviewer: "历史审核角色",
};

export function formatNzd(value: number): string {
  return new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD" }).format(asMoney(value));
}
