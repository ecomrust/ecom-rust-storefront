"use client";

import { ButtonLink } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { OrderTotals } from "@/components/order/totals";
import { useCart } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { CartLines, EmptyCart } from "./cart-lines";

export function CartDrawer() {
  const { base, locale, t } = useStore();
  const { cart, drawerOpen, setDrawerOpen } = useCart();
  const close = () => setDrawerOpen(false);
  return (
    <Dialog open={drawerOpen} onClose={close} title={t.cart.title} closeLabel={t.nav.closeCart} drawer="right">
      {cart?.items.length ? (
        <>
          <p className="text-label text-muted">{t.cart.items(cart.total_quantity)}</p>
          <CartLines cart={cart} onNavigate={close} />
          <div className="mt-auto flex flex-col gap-4 border-t border-border pt-4">
            <OrderTotals totals={cart} locale={locale} t={t} />
            {cart.totals_stale ? (
              <p className="text-muted">{t.totals.updating}</p>
            ) : (
              <ButtonLink href={`${base}/checkout/${cart.id}`} variant="primary">
                {t.cart.checkout}
              </ButtonLink>
            )}
            <div onClick={close}>
              <ButtonLink href={`${base}/cart`} className="w-full">
                {t.cart.view}
              </ButtonLink>
            </div>
          </div>
        </>
      ) : (
        <EmptyCart onNavigate={close} />
      )}
    </Dialog>
  );
}
