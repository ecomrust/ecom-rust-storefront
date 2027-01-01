import type { Totals } from "@ecom/sdk/types";
import { Money } from "@/components/ui";
import type { Messages } from "@/i18n";
import { formatMoney, toMinor } from "@/lib/utils/money";

export interface TotalsRow {
  key: string;
  label: string;
  /** A signed decimal string. */
  amount: string;
}

const minus = (amount: string) => `-${amount}`;
const positive = (amount?: string): amount is string => amount !== undefined && toMinor(amount) > 0n;

/** The rows that add up to `total`. Inclusive tax is already inside the prices. */
export function totalsRows(totals: Totals, t: Messages): TotalsRow[] {
  return [
    { key: "item_total", label: t.totals.item_total, amount: totals.item_total },
    ...totals.discounts.map((d) => ({ key: `discount-${d.id}`, label: d.label, amount: minus(d.amount) })),
    ...totals.fees.map((f) => ({ key: `fee-${f.id}`, label: f.label, amount: f.amount })),
    { key: "delivery_total", label: t.totals.delivery_total, amount: totals.delivery_total },
    ...totals.tax_lines.filter((l) => !l.included).map((l) => ({ key: `tax-${l.id}`, label: l.name, amount: l.amount })),
  ];
}

export function OrderTotals({ totals, locale, t, updating }: { totals: Totals; locale: string; t: Messages; updating?: boolean }) {
  const money = (amount: string) =>
    amount.startsWith("-") ? `−${formatMoney(amount.slice(1), totals.currency, locale)}` : formatMoney(amount, totals.currency, locale);
  const row = ({ key, label, amount }: TotalsRow, className = "", testId?: string) => (
    <div key={key} className={`flex justify-between gap-4 ${className}`}>
      <dt className={`min-w-0 wrap-anywhere ${testId ? "" : "text-muted"}`}>{label}</dt>
      <dd data-testid={testId} className="shrink-0 whitespace-nowrap">
        <Money>{money(amount)}</Money>
      </dd>
    </div>
  );
  const after: TotalsRow[] = [];
  if (positive(totals.gift_card_total)) after.push({ key: "gift_card", label: t.totals.gift_card_total, amount: minus(totals.gift_card_total) });
  if (positive(totals.store_credit_total)) after.push({ key: "store_credit", label: t.totals.store_credit_total, amount: minus(totals.store_credit_total) });
  if (positive(totals.amount_due)) after.push({ key: "amount_due", label: t.totals.amount_due, amount: totals.amount_due });
  const bare = !totals.discounts.length && !totals.fees.length && !totals.tax_lines.length;

  return (
    <div aria-busy={updating || undefined} className="flex min-w-0 flex-col gap-2">
      <dl className="flex flex-col gap-2">
        {totalsRows(totals, t).map((r) => row(r))}
        {row({ key: "total", label: t.totals.total, amount: totals.total }, "border-t border-border pt-2 font-semibold", "total")}
        {positive(totals.included_tax_total) && (
          <div className="text-right text-label text-muted">
            <dt className="sr-only">{t.totals.included_tax_total}</dt>
            <dd className="tabular-nums">{t.totals.includesTax(money(totals.included_tax_total))}</dd>
          </div>
        )}
        {after.map((r) => row(r))}
      </dl>
      {updating ? (
        <p role="status" className="text-label text-muted">{t.totals.updating}</p>
      ) : (
        bare && <p className="text-label text-muted">{t.totals.empty}</p>
      )}
    </div>
  );
}
