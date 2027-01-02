"use client";

import Link from "next/link";
import { useState } from "react";
import type { Cart, Line } from "@ecom/sdk/types";
import { Banner, Button, ButtonLink, EmptyState, Icon, Money } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/dialog";
import { useCart } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { errorCopy } from "@/i18n";
import { cartProblems } from "@/lib/checkout/requirements";
import { formatMoney } from "@/lib/utils/money";
import { QuantityPicker } from "./quantity";

export function EmptyCart({ onNavigate }: { onNavigate?: () => void }) {
  const { base, t } = useStore();
  const { surface } = useCart();
  const browse = surface === "b2b" ? `${base}/b2b` : `${base}/products`;
  return (
    <div onClick={(event) => (event.target as HTMLElement).closest("a") && onNavigate?.()}>
      <EmptyState copy={t.empty.cart} action={<ButtonLink href={browse}>{t.home.browse}</ButtonLink>} />
    </div>
  );
}

export function CartLines({ cart, onNavigate }: { cart: Cart; onNavigate?: () => void }) {
  const { t } = useStore();
  const { error } = useCart();
  const stray = error && !error.source.startsWith("add:") && !cart.items.some((line) => line.id === error.source);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {cartProblems(cart).map((problem) => (
        <Banner key={problem.code}>{t.requirements[problem.code] ?? t.errors.action}</Banner>
      ))}
      {stray && <Banner>{errorCopy(t, error.code)}</Banner>}
      <ul className="flex flex-col divide-y divide-border">
        {cart.items.map((line) => (
          <CartLine key={line.id} line={line} cart={cart} onNavigate={onNavigate} />
        ))}
      </ul>
    </div>
  );
}

function CartLine({ line, cart, onNavigate }: { line: Line; cart: Cart; onNavigate?: () => void }) {
  const { base, locale, t } = useStore();
  const { pending, error, updateItem, removeItem, surface } = useCart();
  const [confirming, setConfirming] = useState(false);
  const busy = pending === line.id;
  const money = (amount: string) => formatMoney(amount, cart.currency, locale);
  const productHref = surface === "b2b" ? `${base}/b2b/products/${line.product_id}` : `${base}/products/${line.product_id}`;
  return (
    <li className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
      <div className="flex justify-between gap-4">
        <div className="flex min-w-0 flex-col">
          <Link href={productHref} onClick={onNavigate} className="font-semibold break-words hover:underline">
            {line.name}
          </Link>
          {line.options_text && <p className="text-label text-muted">{line.options_text}</p>}
          <Money className="text-muted">{money(line.price)}</Money>
        </div>
        <Money className="shrink-0 font-semibold">{money(line.amount)}</Money>
      </div>
      <div className="flex items-center justify-between gap-4">
        <QuantityPicker value={line.quantity} label={`${t.product.quantity}: ${line.name}`} disabled={pending !== null} onChange={(q) => updateItem(line.id, q)} />
        <Button variant="destructive" aria-label={`${t.cart.remove}: ${line.name}`} square disabled={pending !== null} onClick={() => setConfirming(true)}>
          <Icon name="trash" />
        </Button>
      </div>
      {error?.source === line.id && <Banner>{errorCopy(t, error.code)}</Banner>}
      <ConfirmDialog
        open={confirming}
        title={t.cart.remove}
        body={t.cart.confirmRemove}
        confirmLabel={t.cart.remove}
        keepLabel={t.cart.keep}
        pending={busy}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          await removeItem(line.id);
          setConfirming(false);
        }}
      />
    </li>
  );
}
