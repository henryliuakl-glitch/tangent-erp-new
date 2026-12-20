import { asMoney, roundMoney } from "./domain";

export type BookEntry = {
  id: string;
  date: string;
  kind: string;
  amount: number;
  description: string;
  counterparty: string;
  shareholderId: string | null;
  status: string;
  voidedAt: string | null;
};

export type BookShareholder = { id: string; name: string };

export type ShareholderTotal = {
  key: string;
  name: string;
  invested: number;
  loan: number;
  count: number;
};

const INVESTMENT_KINDS = new Set(["capital", "loan", "loan_repayment"]);

export function shareholderName(entry: BookEntry, shareholders: BookShareholder[]): string {
  const linked = shareholders.find((item) => item.id === entry.shareholderId);
  if (linked?.name.trim()) return linked.name.trim();
  if (entry.counterparty.trim()) return entry.counterparty.trim();
  return "未注明股东";
}

export function contributionBook(entries: BookEntry[], shareholders: BookShareholder[]) {
  const confirmed = entries.filter((entry) => INVESTMENT_KINDS.has(entry.kind) && entry.status === "approved" && !entry.voidedAt);
  const pending = entries.filter((entry) => INVESTMENT_KINDS.has(entry.kind) && (entry.status === "pending" || entry.status === "returned") && !entry.voidedAt);
  const totals = new Map<string, ShareholderTotal>();
  for (const entry of confirmed) {
    const name = shareholderName(entry, shareholders);
    const key = name.toLocaleLowerCase("en-NZ");
    const current = totals.get(key) || { key, name, invested: 0, loan: 0, count: 0 };
    const amount = asMoney(entry.amount);
    if (entry.kind === "capital") current.invested = roundMoney(current.invested + amount);
    if (entry.kind === "loan") current.loan = roundMoney(current.loan + amount);
    if (entry.kind === "loan_repayment") current.loan = roundMoney(current.loan - amount);
    current.count += 1;
    totals.set(key, current);
  }
  const rows = [...totals.values()].sort((a, b) => b.invested - a.invested || a.name.localeCompare(b.name, "zh"));
  return {
    invested: roundMoney(rows.reduce((sum, row) => sum + row.invested, 0)),
    loan: roundMoney(rows.reduce((sum, row) => sum + row.loan, 0)),
    rows,
    confirmed: confirmed.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)),
    pending,
  };
}
