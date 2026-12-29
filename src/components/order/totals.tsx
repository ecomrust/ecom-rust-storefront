import { Money } from "@/components/ui";
import type { Messages } from "@/i18n";
import { formatMoney, isZero } from "@/lib/utils/money";

export interface TotalsSource {
  currency: string;
  item_total: string;
  delivery_total: string;
  discount_total?: string;
  additional_tax_total?: string;
  total: string;
}

export function OrderTotals({ totals, locale, t }: { totals: TotalsSource; locale: string; t: Messages }) {
  const rows: [string, string][] = [[t.totals.item_total, totals.item_total]];
  if (totals.discount_total && !isZero(totals.discount_total)) rows.push([t.totals.discount_total, `-${totals.discount_total}`]);
  rows.push([t.totals.delivery_total, totals.delivery_total]);
  if (totals.additional_tax_total && !isZero(totals.additional_tax_total)) {
    rows.push([t.totals.additional_tax_total, totals.additional_tax_total]);
  }
  const money = (amount: string) => formatMoney(amount, totals.currency, locale);
  return (
    <dl className="flex flex-col gap-2">
      {rows.map(([label, amount]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="text-muted">{label}</dt>
          <dd>
            <Money>{money(amount)}</Money>
          </dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t border-border pt-2 font-semibold">
        <dt>{t.totals.total}</dt>
        <dd data-testid="total">
          <Money>{money(totals.total)}</Money>
        </dd>
      </div>
    </dl>
  );
}
