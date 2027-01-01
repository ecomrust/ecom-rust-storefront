"use client";

import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { Cart } from "@ecom/sdk/types";
import { addToCart, reloadCart, removeCartItem, updateCartItem } from "@/lib/actions/cart";
import { reloadCheckout } from "@/lib/actions/checkout";
import { cartMayDiffer } from "@/lib/checkout/codes";
import type { ActionError, ActionResult } from "@/types/action";

interface CartValue {
  cart: Cart | null;
  surface: "shop" | "b2b";
  pending: string | null;
  error: (ActionError & { source: string }) | null;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  replace: (cart: Cart | null) => void;
  addItem: (variantId: string, quantity: number) => Promise<void>;
  updateItem: (itemId: string, quantity: number) => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
  write: (call: () => Promise<ActionResult<Cart>>) => Promise<ActionResult<Cart>>;
  stale: boolean;
}

const CartContext = createContext<CartValue | null>(null);

export const networkError: ActionError = { code: "network_error", message: "", fields: {}, details: {} };

export function CartProvider({ initial, children, surface = "shop" }: { initial: Cart | null; children: ReactNode; surface?: "shop" | "b2b" }) {
  const router = useRouter();
  const [cart, setCart] = useState(initial);
  const [seen, setSeen] = useState(initial);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<CartValue["error"]>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [stale, setStale] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  if (seen !== initial) {
    setSeen(initial);
    setCart(initial);
    setStale(false);
  }

  function mutate(source: string, call: () => Promise<ActionResult<Cart>>) {
    setPending(source);
    setError(null);
    const next = queue.current.then(async () => {
      const result = await call().catch(() => ({ ok: false as const, error: networkError }));
      setPending(null);
      if (result.ok) {
        setCart(result.data);
        setStale(false);
        return true;
      }
      if (result.error.code === "cart_mismatch") router.refresh();
      setError({ ...result.error, source });
      return false;
    });
    queue.current = next;
    return next;
  }

  const value: CartValue = {
    cart,
    surface,
    pending,
    error,
    drawerOpen,
    replace: setCart,
    stale,
    write: (call) => {
      setPending("codes");
      setError(null);
      const next = queue.current.then(async () => {
        const result = await call().catch(() => ({ ok: false as const, error: networkError }));
        if (result.ok) {
          setCart(result.data);
          setStale(false);
        } else if (result.error.code === "cart_mismatch") router.refresh();
        else if (cart && cartMayDiffer(result.error.code)) {
          // This reload also refreshes the pages cached for Back.
          const fresh = await reloadCheckout(cart.id).catch(() => undefined);
          if (fresh?.ok) setCart(fresh.data.completed_at ? null : fresh.data);
          setStale(!fresh?.ok);
        }
        setPending(null);
        return result;
      });
      queue.current = next;
      return next;
    },
    setDrawerOpen: (open) => {
      setError(null);
      setDrawerOpen(open);
      if (open) {
        queue.current = queue.current.then(async () => {
          const result = await reloadCart(surface).catch(() => undefined);
          if (result?.ok) setCart(result.data);
        });
      }
    },
    addItem: async (variantId, quantity) => {
      if (await mutate(`add:${variantId}`, () => addToCart(variantId, quantity, surface))) setDrawerOpen(true);
    },
    updateItem: async (itemId, quantity) => {
      if (cart) await mutate(itemId, () => updateCartItem(cart.id, itemId, quantity));
    },
    removeItem: async (itemId) => {
      if (cart) await mutate(itemId, () => removeCartItem(cart.id, itemId));
    },
  };
  return <CartContext value={value}>{children}</CartContext>;
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart needs a CartProvider");
  return value;
}
