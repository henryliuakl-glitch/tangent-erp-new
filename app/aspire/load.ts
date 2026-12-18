import { createClient } from "@/lib/supabase/server";
import { asMoney, aucklandToday, hasErpAccess, type Flags } from "@/lib/aspire/domain";
import type {
  AccountView, ApprovalView, AspireSnapshot, AuditView, BankLineView, BudgetView, CategoryView,
  ChartView, DocumentView, LedgerView, MemberView, MovementView, NoticeView, ReimbursementItemView,
  ReimbursementView, RuleView, SettingsView, ShareholderView,
} from "@/lib/aspire/snapshot";

const emptySettings: SettingsView = { registered: false, effectiveOn: null, rate: null, fyMonth: null, currency: "NZD" };

function text(value: unknown, fallback = ""): string {
  return value == null ? fallback : String(value);
}
function nullable(value: unknown): string | null {
  return value == null || value === "" ? null : String(value);
}
function flag(value: unknown): boolean {
  return value === true;
}
function flags(row: Record<string, unknown>): Flags {
  return {
    manageAccounts: flag(row.can_manage_accounts),
    approveFinance: flag(row.can_approve_finance),
    record: flag(row.can_record),
    pay: flag(row.can_pay),
    submit: flag(row.can_submit),
    exportData: flag(row.can_export),
  };
}
function member(row: Record<string, unknown>): MemberView {
  return {
    userId: text(row.user_id),
    email: text(row.email),
    fullName: text(row.full_name),
    role: text(row.role, "member"),
    status: text(row.status, "pending"),
    disabledAt: nullable(row.disabled_at),
    flags: flags(row),
  };
}
function missing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message || "");
}

async function rows(db: Awaited<ReturnType<typeof createClient>>, table: string, limit = 300) {
  const result = await db.from(table).select("*").limit(limit);
  return { data: (result.data || []) as Record<string, unknown>[], missing: missing(result.error), error: result.error?.message || null };
}

export async function loadAspire(): Promise<{ userId: string | null; snapshot: AspireSnapshot }> {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  const today = aucklandToday();
  const blank: AspireSnapshot = {
    today, canOpenErp: false, member: null, schemaReady: false, warning: null, truncated: false,
    members: [], ledger: [], categories: [], settings: emptySettings, shareholders: [], movements: [],
    budgets: [], accounts: [], lines: [], reimbursements: [], items: [], documents: [], rules: [],
    approvals: [], audit: [], notices: [], chart: [],
  };
  if (!user) return { userId: null, snapshot: blank };
  const mine = await db.from("aspire_members").select("*").eq("user_id", user.id).maybeSingle();
  const memberships = await db.from("erp_memberships").select("business_unit_id,role").eq("user_id", user.id).in("business_unit_id", ["cus", "care", "astra"]);
  const canOpenErp = !memberships.error && hasErpAccess(memberships.data);
  if (mine.error) return { userId: user.id, snapshot: { ...blank, canOpenErp, warning: mine.error.message } };
  if (!mine.data) return { userId: user.id, snapshot: { ...blank, canOpenErp } };
  const self = member(mine.data as Record<string, unknown>);
  if (self.status !== "approved" || self.disabledAt) return { userId: user.id, snapshot: { ...blank, canOpenErp, member: self } };

  const ledgerRows: Record<string, unknown>[] = [];
  let truncated = false;
  for (let start = 0; start < 2000; start += 500) {
    const page = await db.from("aspire_ledger").select("*").order("transaction_date", { ascending: false }).order("id").range(start, start + 499);
    if (page.error) {
      if (missing(page.error)) return { userId: user.id, snapshot: { ...blank, canOpenErp, member: self, warning: "账本尚未就绪。" } };
      return { userId: user.id, snapshot: { ...blank, canOpenErp, member: self, warning: page.error.message } };
    }
    const chunk = (page.data || []) as Record<string, unknown>[];
    ledgerRows.push(...chunk);
    if (chunk.length < 500) break;
    if (start === 1500 && chunk.length === 500) truncated = true;
  }

  const [categories, settings, shareholders, movements, budgets, accounts, lines, reimbursements, items, documents, rules, approvals, audit, notices, chart, people] = await Promise.all([
    rows(db, "aspire_categories", 200),
    db.from("aspire_settings").select("*").eq("id", 1).maybeSingle(),
    rows(db, "aspire_shareholders", 50),
    rows(db, "aspire_shareholder_movements", 500),
    rows(db, "aspire_budget_items", 100),
    rows(db, "aspire_bank_accounts", 50),
    rows(db, "aspire_bank_lines", 400),
    rows(db, "aspire_reimbursements", 200),
    rows(db, "aspire_reimbursement_items", 500),
    rows(db, "aspire_documents", 300),
    rows(db, "aspire_approval_rules", 50),
    rows(db, "aspire_approvals", 100),
    db.from("aspire_audit_log").select("*").order("created_at", { ascending: false }).limit(80),
    db.from("aspire_notifications").select("*").order("created_at", { ascending: false }).limit(30),
    rows(db, "aspire_chart_accounts", 50),
    db.from("aspire_members").select("*").order("created_at"),
  ]);
  const schemaReady = !categories.missing && !reimbursements.missing && !settings.error;
  const warning = schemaReady ? null : "部分新表尚未应用。请先执行 20261219_aspire_rbac_and_finance.sql，现有账目不会被删除。";
  const settingRow = (settings.data || null) as Record<string, unknown> | null;
  return {
    userId: user.id,
    snapshot: {
      today,
      canOpenErp,
      member: self,
      schemaReady,
      warning,
      truncated,
      members: people.error ? [self] : ((people.data || []) as Record<string, unknown>[]).map(member),
      ledger: ledgerRows.map((row): LedgerView => ({
        id: text(row.id),
        number: text(row.transaction_number, text(row.id).slice(0, 8)),
        date: text(row.transaction_date),
        kind: text(row.kind),
        amount: asMoney(row.amount),
        description: text(row.description),
        counterparty: text(row.counterparty),
        categoryId: nullable(row.category_id),
        gstTreatment: text(row.gst_treatment, "none"),
        gstAmount: asMoney(row.gst_amount),
        paymentAccountId: nullable(row.payment_account_id),
        transferAccountId: nullable(row.transfer_account_id),
        paymentMethod: text(row.payment_method),
        paymentStatus: text(row.payment_status, "unpaid"),
        paidOn: nullable(row.paid_on),
        shareholderId: nullable(row.shareholder_id),
        budgetItemId: nullable(row.budget_item_id),
        fundingType: nullable(row.funding_type),
        status: text(row.status, "pending"),
        reviewNote: nullable(row.review_note),
        createdBy: nullable(row.created_by),
        reviewedBy: nullable(row.reviewed_by),
        reviewedAt: nullable(row.reviewed_at),
        voidedAt: nullable(row.voided_at),
        reversalOf: nullable(row.reversal_of),
        sourceReimbursementId: nullable(row.source_reimbursement_id),
        createdAt: nullable(row.created_at),
      })),
      categories: categories.data.map((row): CategoryView => ({
        id: text(row.id), code: text(row.code), name: text(row.name), kind: text(row.kind), gstTreatment: text(row.gst_treatment, "none"), active: row.active !== false,
      })),
      settings: settingRow ? {
        registered: settingRow.gst_registered === true,
        effectiveOn: nullable(settingRow.gst_effective_on),
        rate: settingRow.gst_rate == null ? null : asMoney(settingRow.gst_rate),
        fyMonth: settingRow.financial_year_start_month == null ? null : Number(settingRow.financial_year_start_month),
        currency: text(settingRow.currency, "NZD"),
      } : emptySettings,
      shareholders: shareholders.data.map((row): ShareholderView => ({
        id: text(row.id), name: text(row.name), memberUserId: nullable(row.member_user_id),
        agreedCapital: row.agreed_capital == null ? null : asMoney(row.agreed_capital), active: row.active !== false,
      })),
      movements: movements.data.map((row): MovementView => ({
        id: text(row.id), shareholderId: nullable(row.shareholder_id), type: text(row.movement_type),
        direction: row.direction === "decrease" ? "decrease" : "increase", amount: asMoney(row.amount),
        ledgerId: nullable(row.ledger_id), note: text(row.note), occurredOn: text(row.occurred_on),
      })),
      budgets: budgets.data.map((row): BudgetView => ({
        id: text(row.id), name: text(row.name), categoryId: nullable(row.category_id),
        planned: row.planned_amount == null ? null : asMoney(row.planned_amount),
        funding: text(row.funding_source), payer: text(row.payer_name), status: text(row.status, "draft"), notes: text(row.notes),
      })),
      accounts: accounts.data.map((row): AccountView => ({
        id: text(row.id), name: text(row.name), kind: text(row.kind), opening: asMoney(row.opening_balance),
        statementBalance: row.statement_balance == null ? null : asMoney(row.statement_balance),
        statementOn: nullable(row.statement_on), active: row.active !== false,
      })),
      lines: lines.data.map((row): BankLineView => ({
        id: text(row.id), accountId: text(row.account_id), date: text(row.occurred_on), amount: asMoney(row.amount),
        direction: row.direction === "out" ? "out" : "in", description: text(row.description), reference: text(row.external_ref),
        source: text(row.source, "book"), matchStatus: text(row.match_status), ledgerId: nullable(row.ledger_id),
      })),
      reimbursements: reimbursements.data.map((row): ReimbursementView => ({
        id: text(row.id), reference: text(row.reference), applicantId: text(row.applicant_id), payerUserId: nullable(row.payer_user_id),
        payerName: text(row.payer_name), expenseDate: text(row.expense_date), amount: asMoney(row.amount), categoryId: nullable(row.category_id),
        purpose: text(row.purpose), status: text(row.status, "draft"), paymentAccountId: nullable(row.payment_account_id),
        paidOn: nullable(row.paid_on), reviewNote: nullable(row.review_note),
      })),
      items: items.data.map((row): ReimbursementItemView => ({
        id: text(row.id), reimbursementId: text(row.reimbursement_id), description: text(row.description), amount: asMoney(row.amount), categoryId: nullable(row.category_id),
      })),
      documents: documents.data.map((row): DocumentView => ({
        id: text(row.id), ledgerId: nullable(row.ledger_id), reimbursementId: nullable(row.reimbursement_id), fileName: text(row.file_name),
        mime: text(row.mime), invoiceNumber: text(row.invoice_number), supplier: text(row.supplier), documentDate: nullable(row.document_date),
        amount: row.amount == null ? null : asMoney(row.amount), duplicateOf: nullable(row.duplicate_of), uploadedBy: text(row.uploaded_by),
      })),
      rules: rules.data.map((row): RuleView => ({
        id: text(row.id), subject: text(row.subject), mode: row.mode === "all" || row.mode === "any" ? row.mode : "single",
        minAmount: row.min_amount == null ? null : asMoney(row.min_amount), approverIds: Array.isArray(row.approver_ids) ? row.approver_ids.map(String) : [],
        blockSelf: row.block_self !== false, active: row.active !== false,
      })),
      approvals: approvals.data.map((row): ApprovalView => ({
        id: text(row.id), subject: text(row.subject), subjectId: text(row.subject_id), status: text(row.status), requestedBy: text(row.requested_by),
        amount: row.amount == null ? null : asMoney(row.amount),
      })),
      audit: ((audit.data || []) as Record<string, unknown>[]).map((row): AuditView => ({
        id: text(row.id), actorId: nullable(row.actor_id), action: text(row.action), entity: text(row.entity), entityId: nullable(row.entity_id), createdAt: text(row.created_at),
      })),
      notices: ((notices.data || []) as Record<string, unknown>[]).map((row): NoticeView => ({
        id: text(row.id), kind: text(row.kind), title: text(row.title), body: text(row.body), readAt: nullable(row.read_at), createdAt: text(row.created_at),
      })),
      chart: chart.data.map((row): ChartView => ({
        id: text(row.id), code: text(row.code), name: text(row.name), accountType: text(row.account_type), gstTreatment: text(row.gst_treatment, "none"), active: row.active !== false,
      })),
    },
  };
}
