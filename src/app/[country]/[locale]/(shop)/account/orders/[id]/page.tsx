import Link from "next/link";
import { notFound } from "next/navigation";
import { AddressText, OrderDate, StatusBadge } from "@/components/account/orders";
import { AccountShell } from "@/components/account/shell";
import { DownloadList } from "@/components/downloads/download-list";
import { ReturnList } from "@/components/returns/return-list";
import { OrderLines } from "@/components/order/lines";
import { PickupLocationText } from "@/components/order/pickup-location";
import { paymentLabel } from "@/components/order/payment-label";
import { OrderTotals } from "@/components/order/totals";
import { Card, Money } from "@/components/ui";
import { messagesFor } from "@/i18n";
import { routeParams, type Region } from "@/i18n/routing";
import { trackingHref } from "@/lib/account";
import { accountRead } from "@/lib/data/account";
import { orNotFound } from "@/lib/data/catalog";
import { isUuid } from "@/lib/utils/ids";
import { formatMoney } from "@/lib/utils/money";

export const metadata = { title: "Order", robots: { index: false } };

export default async function AccountOrder({ params, searchParams }: {
  params: Promise<Region & { id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { base, locale, id } = await routeParams(params);
  const requested = (await searchParams).returned === "1";
  const t = messagesFor(locale);
  const a = t.account;
  const order = await accountRead(base, `${base}/account/orders/${id}`, (api) => {
    if (!isUuid(id)) notFound();
    return orNotFound(api.getCustomerOrder(id));
  });
  const fulfillments = order.fulfillments ?? [];
  const pickup = fulfillments.find((f) => f.fulfillment_type === "pickup");
  const digital = fulfillments.some((f) => f.fulfillment_type === "digital");
  const shipped = digital && fulfillments.every((f) => f.fulfillment_type === "digital") ? null : order.shipping_address;
  return (
    <AccountShell>
      <header className="flex flex-col gap-2">
        <Link href={`${base}/account/orders`} className="inline-flex min-h-11 w-fit items-center text-label text-muted underline">
          {a.backToOrders}
        </Link>
        <h1>{a.orderTitle(order.number)}</h1>
        <div className="flex flex-wrap gap-2">
          <StatusBadge status={order.status} />
          <StatusBadge status={order.fulfillment_status} />
        </div>
        <p className="text-label text-muted">
          {t.order.placedOn} <OrderDate order={order} locale={locale} />
        </p>
      </header>

      <Card className="flex flex-col gap-4">
        <h2>{a.delivery}</h2>
        {fulfillments.length ? (
          <ul className="flex flex-col divide-y divide-border">
            {fulfillments.map((f) => (
              <li key={f.id} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold wrap-anywhere">{f.delivery_method_name ?? f.number}</span>
                  <StatusBadge status={f.status} />
                </div>
                <ul className="text-label text-muted">
                  {f.items.map((item) => (
                    <li key={item.id} className="wrap-anywhere tabular-nums">
                      {item.quantity} × {item.name}
                    </li>
                  ))}
                </ul>
                {f.deliveries.map((d) => {
                  const href = trackingHref(d.tracking_url);
                  return (
                    <p key={d.id} className="wrap-anywhere">
                      {a.tracking}: {d.carrier && `${d.carrier} `}
                      {href ? (
                        <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
                          {d.tracking_number}
                        </a>
                      ) : (
                        d.tracking_number
                      )}
                    </p>
                  );
                })}
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="font-semibold">{t.empty.orderDelivery[0]}</p>
            <p className="text-muted">{t.empty.orderDelivery[1]}</p>
          </div>
        )}
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        {pickup ? (
          <Card className="flex flex-col gap-2">
            <h2>{a.pickup}</h2>
            {pickup.pickup_location ? <PickupLocationText location={pickup.pickup_location} /> : <p className="wrap-anywhere">{pickup.delivery_method_name}</p>}
          </Card>
        ) : shipped && (
          <Card className="flex flex-col gap-2">
            <h2>{t.checkout.address}</h2>
            <AddressText address={shipped} />
          </Card>
        )}
        <Card className="flex flex-col gap-2">
          <h2>{t.order.payment}</h2>
          <StatusBadge status={order.payment_status} />
          {order.payments.length ? (
            <ul className="flex flex-col gap-2">
              {order.payments.map((payment) => (
                <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex min-w-0 flex-wrap items-center gap-2 wrap-anywhere">
                    {paymentLabel(order, payment, t.order.giftCard)}
                    <StatusBadge status={payment.outcome_unknown ? "outcome_unknown" : payment.status} />
                  </span>
                  <Money>{formatMoney(payment.amount, payment.currency, locale)}</Money>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted">{a.noPayment}</p>
          )}
        </Card>
      </div>

      <Card className="flex flex-col gap-4">
        <h2>{t.cart.summary}</h2>
        {order.items.length ? (
          <OrderLines lines={order.items} currency={order.currency} locale={locale} base={base} />
        ) : (
          <p className="text-muted">{a.noItems}</p>
        )}
        <OrderTotals totals={order} locale={locale} t={t} />
      </Card>
      {digital && <DownloadList locale={locale} t={t} orderId={order.id} />}
      <ReturnList order={order} locale={locale} t={t} requested={requested} />
    </AccountShell>
  );
}
