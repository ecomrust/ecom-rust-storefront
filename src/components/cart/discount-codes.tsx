"use client";

import { useEffect, useRef, useState } from "react";
import type { Cart } from "@ecom/sdk/types";
import { Banner, Button, Field } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/dialog";
import { useStore } from "@/contexts/store";
import { applyDiscountCode, removeDiscountCode } from "@/lib/actions/checkout";
import { normalizeCode } from "@/lib/checkout/codes";
import type { ActionResult } from "@/types/action";

/** Runs a cart write in the owner's save order and keeps the cart it returns. */
export type CodeWriter = (call: () => Promise<ActionResult<Cart>>) => Promise<ActionResult<Cart>>;

const known = (code: string) =>
  code.startsWith("coupon_code_") || code.startsWith("gift_card_") ||
  ["promotion_limit_reached", "store_credit_using_gift_card", "tax_calculation_refused", "rate_limit_exceeded",
    "cart_locked_by_payment", "cart_completed", "cart_mismatch", "not_editable"].includes(code);

export function DiscountCodes({ cart, write, disabled }: { cart: Cart; write: CodeWriter; disabled?: boolean }) {
  const { t } = useStore();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"apply" | "remove" | null>(null);
  const [error, setError] = useState<string>();
  const [removeError, setRemoveError] = useState<string>();
  const [status, setStatus] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const running = useRef(false);
  const input = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);

  // Runs after the confirmation dialog has closed and returned focus.
  useEffect(() => {
    if (removing !== null || !refocus.current) return;
    refocus.current = false;
    input.current?.querySelector("input")?.focus();
  }, [removing]);

  // Leave focus where the shopper moved it while the request ran.
  const focusInput = () =>
    requestAnimationFrame(() => {
      const area = input.current;
      const active = document.activeElement;
      if (area && (!active || active === document.body || area.contains(active))) area.querySelector("input")?.focus();
    });
  const copy = (failure: string, fallback: string) => (known(failure) && Object.hasOwn(t.errors, failure) ? t.errors[failure] : fallback);

  async function change(kind: "apply" | "remove", value: string) {
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    setError(undefined);
    setRemoveError(undefined);
    setStatus("");
    const result = await write(() => (kind === "apply" ? applyDiscountCode : removeDiscountCode)(cart.id, value));
    running.current = false;
    setBusy(null);
    setRemoving(null);
    if (kind === "apply") {
      if (result.ok) {
        setCode("");
        const saved = result.data.discount_codes.find((c) => c.code === normalizeCode(value));
        setStatus(saved?.status === "pending" ? t.codes.saved : t.codes.applied);
      } else setError(copy(result.error.code, t.codes.applyError));
      // Apply code was disabled while the request ran.
      focusInput();
    } else if (result.ok) {
      setStatus(t.codes.removed);
      // The removed row took its button with it.
      refocus.current = true;
    } else setRemoveError(copy(result.error.code, t.codes.removeError));
  }

  return (
    <div ref={input} className="flex min-w-0 flex-col gap-2 border-y border-border py-4">
      {!code && <p className="text-label text-muted">{t.codes.help}</p>}
      <form
        noValidate
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (code.trim() && !disabled) void change("apply", code.trim());
        }}
      >
        <Field
          id="discount-code"
          label={t.codes.label}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={128}
          value={code}
          error={error}
          readOnly={busy === "apply"}
          disabled={disabled}
          onChange={(e) => {
            setCode(e.target.value);
            setError(undefined);
          }}
        />
        <Button type="submit" className="self-start" disabled={disabled || busy !== null || !code.trim()}>
          {busy === "apply" ? t.codes.applying : t.codes.apply}
        </Button>
      </form>
      {cart.discount_codes.length ? (
        <ul aria-busy={busy === "remove" || undefined} className="flex flex-col gap-2">
          {cart.discount_codes.map((applied) => (
            <li key={applied.code} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 wrap-anywhere">{applied.code}</span>
                <Button
                  variant="destructive"
                  aria-label={`${t.codes.remove}: ${applied.code}`}
                  disabled={disabled || busy !== null}
                  onClick={() => setRemoving(applied.code)}
                >
                  {t.codes.remove}
                </Button>
              </div>
              {applied.status === "pending" && <p className="text-label wrap-anywhere text-muted">{t.codes.pending(applied.code)}</p>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-label text-muted">{t.codes.none}</p>
      )}
      {removeError && <Banner>{removeError}</Banner>}
      <p role="status" className={status ? "text-label text-muted" : "sr-only"}>{status}</p>
      <ConfirmDialog
        open={removing !== null}
        title={t.codes.remove}
        body={t.codes.confirmRemove(removing ?? "")}
        confirmLabel={busy === "remove" ? t.codes.updating : t.codes.remove}
        keepLabel={t.codes.keep}
        pending={busy === "remove"}
        onConfirm={() => removing && void change("remove", removing)}
        onClose={() => !running.current && setRemoving(null)}
      />
    </div>
  );
}
