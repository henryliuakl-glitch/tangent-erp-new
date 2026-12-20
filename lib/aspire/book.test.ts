import assert from "node:assert/strict";
import test from "node:test";
import { contributionBook } from "./book";

test("shareholder book totals confirmed investments by person", () => {
  const book = contributionBook([
    { id: "1", date: "2026-12-01", kind: "capital", amount: 1200, description: "首期", counterparty: "", shareholderId: "a", status: "approved", voidedAt: null },
    { id: "2", date: "2026-12-02", kind: "capital", amount: 800, description: "第二笔", counterparty: "Henry", shareholderId: null, status: "approved", voidedAt: null },
    { id: "3", date: "2026-12-03", kind: "loan", amount: 300, description: "垫付", counterparty: "Henry", shareholderId: null, status: "approved", voidedAt: null },
    { id: "4", date: "2026-12-04", kind: "capital", amount: 500, description: "未确认", counterparty: "Henry", shareholderId: null, status: "pending", voidedAt: null },
    { id: "5", date: "2026-12-05", kind: "expense", amount: 90, description: "租金", counterparty: "Landlord", shareholderId: null, status: "approved", voidedAt: null },
  ], [{ id: "a", name: "Henry" }]);

  assert.equal(book.invested, 2000);
  assert.equal(book.loan, 300);
  assert.equal(book.rows.length, 1);
  assert.equal(book.rows[0]?.name, "Henry");
  assert.equal(book.pending.length, 1);
  assert.equal(book.confirmed.length, 3);
});
