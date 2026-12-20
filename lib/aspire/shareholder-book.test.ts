import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const book = readFileSync("supabase/migrations/20261220_aspire_shareholder_book.sql", "utf8");
const record = readFileSync("supabase/migrations/20261221_aspire_member_record.sql", "utf8");

test("opened Aspire accounts can record shareholder contributions", () => {
  assert.match(book, /true, false, false, false, auth\.uid\(\), now\(\)/);
  assert.match(book, /can_record = true/);
  assert.match(book, /if not public\.aspire_is_active\(\) then/);
  assert.match(record, /set can_record = true/);
  assert.match(record, /if not public\.aspire_is_active\(\) then/);
  assert.match(record, /can_record = true/);
});
