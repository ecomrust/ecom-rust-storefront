import Link from "next/link";
import type { Line } from "@ecom/sdk/types";
import { Money } from "@/components/ui";
import { formatMoney } from "@/lib/utils/money";

export function OrderLines({ lines, currency, locale, base, productBase }: { lines: Line[]; currency: string; locale: string; base: string; productBase?: string }) {
  const money = (amount: string) => formatMoney(amount, currency, locale);
  const root = productBase ?? `${base}/products`;
  return (
    <ul className="flex flex-col divide-y divide-border">
      {lines.map((line) => (
        <li key={line.id} className="flex justify-between gap-4 py-2">
          <div className="min-w-0">
            <Link href={`${root}/${line.product_id}`} className="break-words hover:underline">
              {line.name}
            </Link>
            {line.options_text && <p className="text-label text-muted">{line.options_text}</p>}
            <p className="text-label text-muted tabular-nums">
              {line.quantity} × {money(line.price)}
            </p>
          </div>
          <Money className="shrink-0">{money(line.amount)}</Money>
        </li>
      ))}
    </ul>
  );
}
