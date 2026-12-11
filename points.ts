export const POINTS_BY_CONDITION = {
  "輕微閱讀痕跡": 5,
  "保存良好": 10,
  "近全新": 15,
} as const;

export type BookCondition = keyof typeof POINTS_BY_CONDITION;
export type CreditResult =
  | { ok: true; isbn: string; points: number; balance: number }
  | { ok: false; reason: "invalid_isbn" | "duplicate_isbn" };
export type DebitResult =
  | { ok: true; balance: number }
  | { ok: false; reason: "invalid_amount" | "insufficient_points" | "already_redeemed" };

export function pointsForCondition(condition: BookCondition): number {
  return POINTS_BY_CONDITION[condition];
}

export function normalizeIsbn(value: string): string {
  return value.replace(/[\s-]/g, "").toUpperCase();
}

/** Validate ISBN check digits and return the canonical ISBN-13 when possible. */
export function normalizeIsbn13(value: string): string | null {
  const isbn = normalizeIsbn(value);
  if (/^\d{13}$/.test(isbn)) {
    const sum = [...isbn.slice(0, 12)].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
    return (10 - sum % 10) % 10 === Number(isbn[12]) ? isbn : null;
  }
  if (!/^\d{9}[\dX]$/.test(isbn)) return null;
  const sum10 = [...isbn].reduce((total, digit, index) => total + (digit === "X" ? 10 : Number(digit)) * (10 - index), 0);
  if (sum10 % 11 !== 0) return null;
  const prefix = `978${isbn.slice(0, 9)}`;
  const sum13 = [...prefix].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return `${prefix}${(10 - sum13 % 10) % 10}`;
}

export function creditBookPoints(
  balance: number,
  receivedIsbns: string[],
  rawIsbn: string,
  condition: BookCondition,
): CreditResult {
  const isbn = normalizeIsbn(rawIsbn);
  if (!/^(\d{13}|\d{9}[\dX])$/.test(isbn)) return { ok: false, reason: "invalid_isbn" };
  if (receivedIsbns.includes(isbn)) return { ok: false, reason: "duplicate_isbn" };
  const points = pointsForCondition(condition);
  return { ok: true, isbn, points, balance: balance + points };
}

export function debitBookPoints(balance: number, price: number, alreadyRedeemed: boolean): DebitResult {
  if (alreadyRedeemed) return { ok: false, reason: "already_redeemed" };
  if (!Number.isInteger(price) || price <= 0) return { ok: false, reason: "invalid_amount" };
  if (balance < price) return { ok: false, reason: "insufficient_points" };
  return { ok: true, balance: balance - price };
}
