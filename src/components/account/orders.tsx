import Link from "next/link";
import type { Address, OrderSummary } from "@ecom/sdk/types";
import { Badge, Money } from "@/components/ui";
import type { Messages } from "@/i18n";
import { addressLines } from "@/lib/account";
import { formatMoney } from "@/lib/utils/money";

const SUCCESS = new Set(["placed", "paid", "completed", "fulfilled", "delivered", "shipped", "refunded"]);

export function StatusBadge({ status }: { status: string }) {
  return <Badge success={SUCCESS.has(status)}>{status.replaceAll("_", " ")}</Badge>;
}

export function OrderDate({ order, locale }: { order: OrderSummary; locale: string }) {
  const at = order.completed_at ?? order.created_at;
  return <time dateTime={at}>{new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(at))}</time>;
}

export function OrderList({ orders, base, locale, t }: { orders: OrderSummary[]; base: string; locale: string; t: Messages }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
      {orders.map((order) => (
        <li key={order.id}>
          <Link href={`${base}/account/orders/${order.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 p-4 hover:bg-background">
            <span className="flex min-w-0 flex-col gap-1">
              <span className="font-semibold wrap-anywhere">
                <span className="sr-only">{t.order.number} </span>
                {order.number}
              </span>
              <span className="text-label text-muted">
                <OrderDate order={order} locale={locale} />
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-4">
              <StatusBadge status={order.status} />
              <Money>{formatMoney(order.total, order.currency, locale)}</Money>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function AddressText({ address }: { address: Address }) {
  return (
    <address className="flex flex-col not-italic wrap-anywhere">
      {addressLines(address).map((line, i) => (
        <span key={i}>{line}</span>
      ))}
    </address>
  );
}
