"use client";

import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { Cart } from "@ecom/sdk/types";
import { addToCart, reloadCart, removeCartItem, updateCartItem } from "@/lib/actions/cart";
import type { ActionError, ActionResult } from "@/types/action";

interface CartValue {
  cart: Cart | null;
  pending: string | null;
  error: (ActionError & { source: string }) | null;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  replace: (cart: Cart | null) => void;
  addItem: (variantId: string, quantity: number) => Promise<void>;
  updateItem: (itemId: string, quantity: number) => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
}

const CartContext = createContext<CartValue | null>(null);

export const networkError: ActionError = { code: "network_error", message: "", fields: {}, details: {} };

export function CartProvider({ initial, children }: { initial: Cart | null; children: ReactNode }) {
  const router = useRouter();
  const [cart, setCart] = useState(initial);
  const [seen, setSeen] = useState(initial);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<CartValue["error"]>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  if (seen !== initial) {
    setSeen(initial);
    setCart(initial);
  }

  function mutate(source: string, call: () => Promise<ActionResult<Cart>>) {
    setPending(source);
    setError(null);
    const next = queue.current.then(async () => {
      const result = await call().catch(() => ({ ok: false as const, error: networkError }));
      setPending(null);
      if (result.ok) {
        setCart(result.data);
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
    pending,
    error,
    drawerOpen,
    replace: setCart,
    setDrawerOpen: (open) => {
      setError(null);
      setDrawerOpen(open);
      if (open && cart) {
        queue.current = queue.current.then(async () => {
          const result = await reloadCart().catch(() => undefined);
          if (result?.ok) setCart(result.data);
        });
      }
    },
    addItem: async (variantId, quantity) => {
      if (await mutate(`add:${variantId}`, () => addToCart(variantId, quantity))) setDrawerOpen(true);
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
