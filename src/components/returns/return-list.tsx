import { Suspense } from "react";
import { StoreApiError, type Order, type OrderReturn, type ReturnReason } from "@ecom/sdk";
import { RequestReturn } from "./return-form";
import { StatusBadge } from "@/components/account/orders";
import { Banner, Card, Money, Skeleton } from "@/components/ui";
import type { Messages } from "@/i18n";
import { storeClient } from "@/lib/api/client";
import { returnableItems, returnItemName } from "@/lib/returns";
import { formatMoney } from "@/lib/utils/money";
import { ReturnRequested } from "./return-requested";
import { RetryReturns } from "./retry-returns";

interface Props {
  order: Order;
  locale: string;
  t: Messages;
  requested?: boolean;
}

/** The order's returns, loaded apart from the rest of the page. */
export function ReturnList(props: Props) {
  const label = props.t.returns.loadingList;
  return (
    <Suspense
      fallback={
        <div role="status" aria-label={label} className="flex flex-col gap-2">
          <p className="text-label text-muted">{label}</p>
          <Skeleton className="h-24" />
        </div>
      }
    >
      <Returns {...props} />
    </Suspense>
  );
}

async function Returns({ order, locale, t, requested }: Props) {
  const copy = t.returns;
  let records: OrderReturn[];
  let reasons: ReturnReason[] = [];
  try {
    records = (await storeClient().listOrderReturns(order.id)).data;
  } catch (error) {
    if (!(error instanceof StoreApiError)) throw error;
    return (
      <Card className="flex flex-col gap-4">
        <h2>{copy.title}</h2>
        <Banner>{copy.listError}</Banner>
        <RetryReturns />
      </Card>
    );
  }
  try {
    reasons = (await storeClient().listReturnReasons()).data;
  } catch (error) {
    if (!(error instanceof StoreApiError)) throw error;
  }
  const eligible = returnableItems(order, records);
  return (
    <Card className="flex flex-col gap-4">
      <h2>{copy.title}</h2>
      {requested && <ReturnRequested />}
      {records.length ? (
        <ul className="flex flex-col divide-y divide-border">
          {records.map((record) => (
            <li key={record.id} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold wrap-anywhere">{record.number}</span>
                <StatusBadge status={record.status} />
              </div>
              <ul className="text-label text-muted">
                {record.lines.map((line) => (
                  <li key={line.id} className="wrap-anywhere tabular-nums">
                    {line.quantity} × {returnItemName(order, line.fulfillment_item_id)}
                  </li>
                ))}
              </ul>
              {(record.status === "refunded" || record.settlement_status === "completed") && (
                <p className="flex flex-wrap items-center gap-2">
                  <span>{copy.refundTotal}</span>
                  <Money>{formatMoney(record.refund_total, record.currency, locale)}</Money>
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="font-semibold">{t.empty.returns[0]}</p>
          <p className="text-muted">{t.empty.returns[1]}</p>
        </div>
      )}
      {eligible.length > 0
        ? <RequestReturn orderId={order.id} items={eligible} reasons={reasons} />
        : <p className="text-muted">{copy.noneEligible}</p>}
    </Card>
  );
}
