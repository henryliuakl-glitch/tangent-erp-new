import assert from "node:assert/strict";
import test from "node:test";
import {
  approvalComplete,
  asMoney,
  aucklandToday,
  budgetVariance,
  capitalPosition,
  canReview,
  countsAsOperating,
  csvCell,
  decideAspireGate,
  documentStoragePath,
  duplicateInvoice,
  flagsForRole,
  gstAmount,
  hasErpAccess,
  isSafeDocumentPath,
  loanBalance,
  monthlyTrend,
  operatingTotals,
  parseBankCsv,
  previousWindow,
  ratioChange,
  selectApprovalRule,
  suggestBankMatches,
  sumsMatch,
  transitionReimbursement,
} from "./domain";

const none = flagsForRole("viewer");

test("role presets keep payment, approval and account admin separate", () => {
  for (const role of ["account_admin", "finance_approver", "finance_operator", "member", "viewer", "accountant"] as const) {
    assert.equal(flagsForRole(role).pay, false);
  }
  assert.equal(flagsForRole("account_admin").manageAccounts, true);
  assert.equal(flagsForRole("account_admin").approveFinance, false);
  assert.equal(flagsForRole("account_admin").record, false);
  assert.equal(flagsForRole("finance_approver").approveFinance, true);
  assert.equal(flagsForRole("finance_approver").manageAccounts, false);
  assert.equal(flagsForRole("finance_operator").record, true);
  assert.equal(flagsForRole("member").record, false);
  assert.equal(flagsForRole("member").submit, true);
  assert.equal(flagsForRole("viewer").submit, false);
  assert.equal(flagsForRole("accountant").exportData, true);
  assert.equal(flagsForRole("accountant").record, false);
});

test("aspire-only users cannot reach other entities by path", () => {
  for (const pathname of ["/family", "/finance", "/students", "/teaching", "/crm", "/vehicles", "/"]) {
    assert.deepEqual(decideAspireGate({ pathname, aspireStatus: "approved", hasErpAccess: false }), { type: "redirect", pathname: "/aspire" });
    assert.deepEqual(decideAspireGate({ pathname, aspireStatus: "pending", hasErpAccess: false }), { type: "redirect", pathname: "/aspire" });
    assert.deepEqual(decideAspireGate({ pathname, aspireStatus: "rejected", hasErpAccess: false }), { type: "redirect", pathname: "/aspire" });
  }
  assert.equal(decideAspireGate({ pathname: "/aspire", aspireStatus: "approved", hasErpAccess: false }).type, "allow");
  assert.equal(decideAspireGate({ pathname: "/finance", aspireStatus: "approved", hasErpAccess: true }).type, "continue");
  assert.equal(decideAspireGate({ pathname: "/aspire", aspireStatus: "none", hasErpAccess: true }).type, "allow");
  assert.equal(decideAspireGate({ pathname: "/finance", aspireStatus: "none", hasErpAccess: false }).type, "continue");
});

test("ERP access is membership, not a cookie", () => {
  assert.equal(hasErpAccess([{ business_unit_id: "cus", role: "teacher" }]), false);
  assert.equal(hasErpAccess([{ business_unit_id: "cus", role: "owner" }]), true);
  assert.equal(hasErpAccess([{ business_unit_id: "astra", role: "teacher" }]), true);
  assert.equal(hasErpAccess([]), false);
});

test("GST is not assumed", () => {
  assert.equal(gstAmount({ registered: false, rate: null, effectiveOn: null, date: "2026-12-01", treatment: "inclusive", amount: 115 }).ok, false);
  assert.equal(gstAmount({ registered: true, rate: null, effectiveOn: null, date: "2026-12-01", treatment: "exclusive", amount: 100 }).ok, false);
  assert.deepEqual(gstAmount({ registered: true, rate: 0.15, effectiveOn: "2026-04-01", date: "2026-12-01", treatment: "inclusive", amount: 115 }), { ok: true, gst: 15 });
  assert.deepEqual(gstAmount({ registered: true, rate: 0.15, effectiveOn: null, date: "2026-12-01", treatment: "exclusive", amount: 100 }), { ok: true, gst: 15 });
  assert.deepEqual(gstAmount({ registered: false, rate: null, effectiveOn: null, date: "2026-12-01", treatment: "none", amount: 100 }), { ok: true, gst: 0 });
  assert.equal(gstAmount({ registered: true, rate: 0.15, effectiveOn: "2026-12-02", date: "2026-12-01", treatment: "inclusive", amount: 115 }).ok, false);
});

test("capital, loans, transfers and unpaid reimbursements are not operating profit", () => {
  const totals = operatingTotals([
    { date: "2026-12-01", kind: "income", amount: 200, status: "approved" },
    { date: "2026-12-02", kind: "expense", amount: 40, status: "approved" },
    { date: "2026-12-02", kind: "expense", amount: 15, status: "pending" },
    { date: "2026-12-03", kind: "capital", amount: 500, status: "approved" },
    { date: "2026-12-03", kind: "loan", amount: 80, status: "approved" },
    { date: "2026-12-04", kind: "loan_repayment", amount: 30, status: "approved" },
    { date: "2026-12-04", kind: "dividend", amount: 10, status: "approved" },
    { date: "2026-12-05", kind: "transfer", amount: 70, status: "approved" },
    { date: "2026-12-05", kind: "reimbursement", amount: 25, status: "approved" },
    { date: "2026-12-06", kind: "expense", amount: 5, status: "approved", voidedAt: "2026-12-07" },
    { date: "2026-12-06", kind: "expense", amount: 5, status: "approved", reversalOf: "x" },
  ]);
  assert.equal(totals.income, 200);
  assert.equal(totals.expense, 40);
  assert.equal(totals.operatingResult, 160);
  assert.equal(totals.capital, 500);
  assert.equal(totals.transfer, 70);
  assert.equal(totals.legacyReimbursement, 25);
  assert.equal(countsAsOperating({ date: "2026-12-01", kind: "capital", amount: 1, status: "approved" }), false);
});

test("agreed capital is configurable and excess is not reclassified", () => {
  assert.equal(capitalPosition(null, 8000).remaining, null);
  assert.equal(capitalPosition(null, 8000).autoReclassifiedAsLoan, 0);
  const over = capitalPosition(5000, 6200);
  assert.equal(over.excess, 1200);
  assert.equal(over.remaining, 0);
  assert.equal(over.autoReclassifiedAsLoan, 0);
  assert.equal(capitalPosition(5000, 1000).remaining, 4000);
});

test("applicants cannot approve themselves and payment is a later step", () => {
  const approver = flagsForRole("finance_approver");
  const applicant = { ...flagsForRole("member"), pay: true };
  assert.equal(canReview("a", "a", true), false);
  assert.equal(transitionReimbursement({ status: "under_review", action: "approve", actorId: "a", applicantId: "a", flags: approver }).ok, false);
  assert.deepEqual(transitionReimbursement({ status: "draft", action: "submit", actorId: "a", applicantId: "a", flags: applicant }), { ok: true, status: "submitted" });
  assert.deepEqual(transitionReimbursement({ status: "submitted", action: "review", actorId: "b", applicantId: "a", flags: approver }), { ok: true, status: "under_review" });
  assert.deepEqual(transitionReimbursement({ status: "under_review", action: "approve", actorId: "b", applicantId: "a", flags: approver }), { ok: true, status: "approved" });
  assert.equal(transitionReimbursement({ status: "approved", action: "pay", actorId: "b", applicantId: "a", flags: approver }).ok, false);
  assert.deepEqual(transitionReimbursement({ status: "approved", action: "pay", actorId: "a", applicantId: "a", flags: applicant }), { ok: true, status: "paid" });
  assert.equal(transitionReimbursement({ status: "paid", action: "reconcile", actorId: "c", applicantId: "a", flags: flagsForRole("finance_operator") }).ok, true);
});

test("approval rules do not invent an amount threshold", () => {
  const fallback = selectApprovalRule([{ subject: "expense", mode: "single", minAmount: null, approverIds: [], blockSelf: true, active: true }], "expense", 99999);
  assert.equal(fallback?.minAmount, null);
  const specific = selectApprovalRule([
    { subject: "expense", mode: "single", minAmount: null, approverIds: [], blockSelf: true, active: true },
    { subject: "expense", mode: "all", minAmount: 1000, approverIds: ["b", "c"], blockSelf: true, active: true },
  ], "expense", 1500);
  assert.equal(specific?.mode, "all");
  assert.equal(approvalComplete({ rule: specific, approverId: "b", authorId: "a", approvals: [] }).ok, true);
  const partial = approvalComplete({ rule: specific, approverId: "b", authorId: "a", approvals: [] });
  assert.equal(partial.ok && partial.done, false);
  const done = approvalComplete({ rule: specific, approverId: "c", authorId: "a", approvals: ["b"] });
  assert.equal(done.ok && done.done, true);
  assert.equal(approvalComplete({ rule: specific, approverId: "a", authorId: "a", approvals: [] }).ok, false);
  assert.equal(approvalComplete({ rule: { ...specific!, subject: "reimbursement", blockSelf: false }, approverId: "a", authorId: "a", approvals: [] }).ok, false);
});

test("shareholder loan balance ignores capital", () => {
  const rows = [
    { shareholderId: "s", type: "shareholder_loan" as const, direction: "increase" as const, amount: 100 },
    { shareholderId: "s", type: "loan_repayment" as const, direction: "increase" as const, amount: 40 },
    { shareholderId: "s", type: "share_capital" as const, direction: "increase" as const, amount: 5000 },
  ];
  assert.equal(loanBalance(rows, "s"), 60);
});

test("budget overrun is visible only after a planned amount exists", () => {
  assert.deepEqual(budgetVariance({ planned: null, actual: 400 }), { variance: null, over: false });
  assert.equal(budgetVariance({ planned: 300, actual: 450 }).over, true);
});

test("bank csv, duplicates, suggestions and split totals", () => {
  const parsed = parseBankCsv("Date,Amount,Description,Reference\n2026-12-01,-12.50,Rent,R1\n2026-12-02,(8.00),Fee,R1\n2026-12-03,20,Tuition,T1\n");
  assert.equal(parsed.errors.length, 0);
  assert.deepEqual(parsed.rows.map((row) => [row.direction, row.amount]), [["out", 12.5], ["out", 8], ["in", 20]]);
  const suggestions = suggestBankMatches({
    lines: [{ id: "l", date: "2026-12-02", amount: 12.5, direction: "out" }],
    entries: [
      { id: "e", date: "2026-12-01", amount: 12.5, kind: "expense" },
      { id: "c", date: "2026-12-01", amount: 12.5, kind: "capital" },
    ],
  });
  assert.deepEqual(suggestions, [{ lineId: "l", entryId: "e" }]);
  assert.equal(sumsMatch([10, 5], [15]), true);
  assert.equal(sumsMatch([10], [9]), false);
  assert.equal(duplicateInvoice({
    invoiceNumber: "INV-1",
    supplier: "ACME",
    amount: 10,
    existing: [{ id: "d", invoiceNumber: "inv-1", supplier: "acme", amount: 10 }],
  }), "d");
});

test("documents stay under the uploader prefix and csv cells are quoted", () => {
  const path = documentStoragePath("11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222", "../rent.pdf");
  assert.equal(path.includes(".."), false);
  assert.equal(isSafeDocumentPath("11111111-1111-1111-1111-111111111111", path), true);
  assert.equal(isSafeDocumentPath("11111111-1111-1111-1111-111111111111", "other/22222222-2222-2222-2222-222222222222/a.pdf"), false);
  assert.equal(csvCell("=cmd"), "\"'=cmd\"");
});

test("Auckland calendar day and empty comparison stay explicit", () => {
  assert.equal(aucklandToday(new Date("2026-12-18T12:00:00Z")), "2026-12-19");
  assert.deepEqual(previousWindow("2026-12-01", "2026-12-31"), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(ratioChange(10, 0), { comparable: false, ratio: null });
  assert.deepEqual(monthlyTrend([]), []);
  assert.equal(asMoney("10.125"), 10.13);
});
