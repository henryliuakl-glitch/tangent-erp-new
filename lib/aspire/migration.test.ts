import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sql = readFileSync("supabase/migrations/20261219_aspire_rbac_and_finance.sql", "utf8");

const tables = [
  "aspire_members",
  "aspire_ledger",
  "aspire_founding_accounts",
  "aspire_signup_intents",
  "aspire_categories",
  "aspire_settings",
  "aspire_documents",
  "aspire_reimbursements",
  "aspire_reimbursement_items",
  "aspire_shareholders",
  "aspire_shareholder_movements",
  "aspire_budget_items",
  "aspire_bank_accounts",
  "aspire_bank_lines",
  "aspire_approval_rules",
  "aspire_approvals",
  "aspire_approval_events",
  "aspire_audit_log",
  "aspire_notifications",
  "aspire_notification_prefs",
  "aspire_chart_accounts",
];

test("every Aspire table enables and forces row level security", () => {
  for (const table of tables) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, "i"));
    assert.match(sql, new RegExp(`alter table public\\.${table} force row level security`, "i"));
  }
});

test("migration does not assume GST, capital caps, or metadata authorization", () => {
  assert.doesNotMatch(sql, /0\.15/);
  assert.doesNotMatch(sql, /\b5000\b/);
  assert.doesNotMatch(sql, /using\s*\([^;]*raw_user_meta_data/i);
  assert.match(sql, /henry\.liu\.akl@gmail\.com/);
  assert.match(sql, /yutongli049@gmail\.com/);
  assert.match(sql, /payment is never implied by a role/i);
  assert.match(sql, /aspire-documents/);
  assert.match(sql, /public = false|public=false/);
  assert.doesNotMatch(sql, /service_role key|SUPABASE_SERVICE_ROLE/i);
});

test("reimbursement self-approval stays blocked in SQL", () => {
  assert.match(sql, /申请人不能审核自己的报销/);
  assert.match(sql, /不能审核自己提交的记录/);
});

test("legacy role and status checks are replaced before rewriting members", () => {
  const dropAt = sql.indexOf("Existing production tables were created with narrower check constraints");
  const rewriteAt = sql.indexOf("when lower(email) = 'henry.liu.akl@gmail.com' and role = 'reviewer' then 'account_admin'");
  assert.ok(dropAt > 0 && rewriteAt > dropAt);
  assert.match(sql, /aspire_members_role_check/);
  assert.match(sql, /'account_admin'/);
  assert.match(sql, /'disabled'/);
  assert.match(sql, /'returned'/);
});
