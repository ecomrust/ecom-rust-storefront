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

export function formatMoney(amount: string, currency: string, locale = "en"): string {
  if (!DECIMAL.test(amount)) throw new Error("Invalid decimal amount");
  const format = new Intl.NumberFormat(locale, { style: "currency", currency });
  return format.format(amount as Intl.StringNumericLiteral);
}
