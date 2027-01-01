"use client";

import { useState } from "react";
import type { Order } from "@ecom/sdk/types";
import { Badge, Banner, Button, ButtonLink, Card, Money } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/dialog";
import { networkError } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { errorCopy } from "@/i18n";
import { cancelOrder } from "@/lib/actions/checkout";
import { paymentState } from "@/lib/checkout/requirements";
import { formatMoney } from "@/lib/utils/money";
import { OrderLines } from "./lines";
import { PickupLocationText } from "./pickup-location";
import { paymentLabel } from "./payment-label";
import { OrderTotals } from "./totals";

export function OrderPlaced({ initial, continueHref, productBase }: { initial: Order; continueHref: string; productBase?: string }) {
  const { base, locale, t } = useStore();
  const [order, setOrder] = useState(initial);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canceled = order.status === "canceled";
  const state = paymentState(order.payments);
  const placedAt = order.completed_at ?? order.created_at;
  const paid = ["paid", "overcharged"].includes(order.payment_status);
  const captured = order.payments.some((p) => p.status === "completed");
  const cancellable = order.status === "placed" && !captured && order.fulfillment_status === "unfulfilled";

  const pickup = order.fulfillments?.find((f) => f.fulfillment_type === "pickup")?.pickup_location;

  async function confirm() {
    setPending(true);
    setError(null);
    const result = await cancelOrder(order.id).catch(() => ({ ok: false as const, error: networkError }));
    setPending(false);
    if (result.ok) {
      setOrder(result.data);
      setConfirming(false);
    } else {
      setError(result.error.code);
    }
  }

  return (
    <div className="mx-auto flex max-w-checkout flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1>{canceled ? t.order.canceled : t.order.placed}</h1>
        <p className="text-muted">{canceled ? t.order.canceledBody : paid ? t.order.paidBody : order.payments.length && !captured ? t.order.body : t.order.freeBody}</p>
      </header>
      {state && <Banner>{state === "unknown" ? t.errors.provider_outcome_unknown : t.errors.processing}</Banner>}
      <Card className="flex flex-col gap-4">
        <div>
          <p className="text-label text-muted">{t.order.number}</p>
          <p data-testid="order-number" className="truncate text-heading font-semibold">
            {order.number}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge success={!canceled}>{order.status}</Badge>
          <Badge>{order.payment_status}</Badge>
        </div>
        <p className="text-label text-muted">
          {t.order.placedOn}{" "}
          <time dateTime={placedAt} suppressHydrationWarning>{new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(placedAt))}</time>
        </p>
        {order.email && <p className="text-label break-all text-muted">{order.email}</p>}
        {order.company_id && <p data-testid="order-company">{order.company_id}</p>}
        {order.po_number && <p data-testid="order-po">{order.po_number}</p>}
      </Card>
      <Card className="flex flex-col gap-4">
        <h2>{t.cart.summary}</h2>
        <OrderLines lines={order.items} currency={order.currency} locale={locale} base={base} productBase={productBase} />
        <OrderTotals totals={order} locale={locale} t={t} />
      </Card>
      {!canceled && order.fulfillments?.some((f) => f.fulfillment_type === "digital") && (
        <Card className="flex flex-col gap-2">
          <h2>{t.downloads.title}</h2>
          <p>{t.downloads.byEmail}</p>
        </Card>
      )}
      {pickup && (
        <Card className="flex flex-col gap-4">
          <h2>{t.account.pickup}</h2>
          <PickupLocationText location={pickup} />
        </Card>
      )}
      {order.payments.length > 0 && (
        <Card className="flex flex-col gap-4">
          <h2>{t.order.payment}</h2>
          <ul className="flex flex-col gap-2">
            {order.payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 flex-wrap items-center gap-2 wrap-anywhere">
                  {paymentLabel(order, payment, t.order.giftCard)}
                  <Badge>{payment.outcome_unknown ? "outcome_unknown" : payment.status}</Badge>
                </span>
                <Money>{formatMoney(payment.amount, payment.currency, locale)}</Money>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
        <ButtonLink href={continueHref}>{t.order.continue}</ButtonLink>
        {cancellable && (
          <Button variant="destructive" onClick={() => setConfirming(true)}>
            {t.order.cancel}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        title={t.order.cancel}
        body={t.order.confirmCancel}
        confirmLabel={pending ? t.order.canceling : t.order.cancel}
        keepLabel={t.order.keep}
        pending={pending}
        onConfirm={confirm}
        onClose={() => {
          setConfirming(false);
          setError(null);
        }}
      >
        {error && <Banner>{errorCopy(t, error)}</Banner>}
      </ConfirmDialog>
    </div>
  );
}
