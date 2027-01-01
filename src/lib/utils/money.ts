const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/** Scales a decimal string by 10^4. */
export function toMinor(amount: string): bigint {
  const match = DECIMAL.exec(amount);
  if (!match) throw new Error("Invalid decimal amount");
  const [, sign, whole, fraction = ""] = match;
  const value = BigInt(whole + fraction.padEnd(4, "0").slice(0, 4));
  return sign ? -value : value;
}

export const isZero = (amount: string) => toMinor(amount) === 0n;

/** Formats a `toMinor` value as a decimal string. */
export function fromMinor(value: bigint): string {
  const sign = value < 0n ? "-" : "";
  const n = value < 0n ? -value : value;
  const whole = n / 10000n;
  const frac = n % 10000n;
  const digits = frac.toString().padStart(4, "0").replace(/0+$/, "");
  const text = `${whole}.${(digits.length < 2 ? digits.padEnd(2, "0") : digits)}`;
  return `${sign}${text}`;
}

/** Amount due before a card payment is taken: cart total minus applied gift card and store credit. */
export function amountDueBeforePayment(cart: { total: string; gift_card_total?: string; store_credit_total?: string }): string {
  const due = toMinor(cart.total) - toMinor(cart.gift_card_total || "0") - toMinor(cart.store_credit_total || "0");
  return fromMinor(due > 0n ? due : 0n);
}

export function formatMoney(amount: string, currency: string, locale = "en"): string {
  if (!DECIMAL.test(amount)) throw new Error("Invalid decimal amount");
  const format = new Intl.NumberFormat(locale, { style: "currency", currency });
  return format.format(amount as Intl.StringNumericLiteral);
}
