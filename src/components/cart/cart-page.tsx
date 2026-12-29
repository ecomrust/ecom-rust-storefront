"use client";

import { useEffect } from "react";
import type { Cart } from "@ecom/sdk/types";
import { OrderTotals } from "@/components/order/totals";
import { Banner, Button, ButtonLink, Card } from "@/components/ui";
import { useCart } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { cartProblems } from "@/lib/checkout/requirements";
import { CartLines, EmptyCart } from "./cart-lines";
import { DiscountCodes } from "./discount-codes";

export function CartPage({ initial }: { initial: Cart | null }) {
  const { base, locale, t } = useStore();
  const { cart, pending, replace, write, stale } = useCart();
  // The shop layout persists across navigation, so seed it with this page's fresh read.
  useEffect(() => replace(initial), [initial, replace]);
  if (!cart?.items.length) return <EmptyCart />;
  return (
    <div className="grid items-start gap-8 md:grid-cols-[1fr_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <p className="text-label text-muted">{t.cart.items(cart.total_quantity)}</p>
        <Card>
          <CartLines cart={cart} />
        </Card>
      </div>
      <aside aria-label={t.cart.summary} className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-surface p-4">
        <h2>{t.cart.summary}</h2>
        <DiscountCodes cart={cart} write={write} />
        <OrderTotals totals={cart} locale={locale} t={t} updating={pending !== null || cart.totals_stale} />
        {stale && <Banner>{t.totals.error}</Banner>}
        {cart.totals_stale || pending || stale || cartProblems(cart).length > 0 ? (
          <Button variant="primary" disabled>
            {cart.totals_stale ? t.totals.updating : t.cart.checkout}
          </Button>
        ) : (
          <ButtonLink href={`${base}/checkout/${cart.id}`} variant="primary">
            {t.cart.checkout}
          </ButtonLink>
        )}
      </aside>
    </div>
  );
}
