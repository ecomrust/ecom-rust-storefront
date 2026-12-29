"use client";

import { OrderTotals } from "@/components/order/totals";
import { Button, ButtonLink, Card } from "@/components/ui";
import { useCart } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { CartLines, EmptyCart } from "./cart-lines";

export function CartPage() {
  const { base, locale, t } = useStore();
  const { cart, pending } = useCart();
  if (!cart?.items.length) return <EmptyCart />;
  return (
    <div className="grid items-start gap-8 md:grid-cols-[1fr_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <p className="text-label text-muted">{t.cart.items(cart.total_quantity)}</p>
        <Card>
          <CartLines cart={cart} />
        </Card>
      </div>
      <aside aria-label={t.cart.summary} className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
        <h2>{t.cart.summary}</h2>
        <OrderTotals totals={cart} locale={locale} t={t} />
        {cart.totals_stale || pending ? (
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
