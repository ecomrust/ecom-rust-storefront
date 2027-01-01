"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import type { ReturnReason } from "@ecom/sdk/types";
import { QuantityPicker } from "@/components/cart/quantity";
import { Banner, Button, inputClass } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/dialog";
import { useStore } from "@/contexts/store";
import { errorCopy } from "@/i18n";
import { requestReturn } from "@/lib/actions/account";
import type { ReturnableItem } from "@/lib/returns";

export function RequestReturn({ orderId, items, reasons }: { orderId: string; items: ReturnableItem[]; reasons: ReturnReason[] }) {
  const { t } = useStore();
  const copy = t.returns;
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const selected = items.filter((item) => chosen[item.id]);
  const count = selected.reduce((sum, item) => sum + chosen[item.id], 0);

  const submit = async () => {
    setPending(true);
    setError(null);
    const result = await requestReturn({
      orderId,
      items: selected.map((item) => ({ fulfillment_item_id: item.id, quantity: chosen[item.id] })),
      reason_id: reason || undefined,
      memo: note,
      key,
    }).catch(() => ({ ok: false as const, error: { code: "network_error", message: "", fields: {}, details: {} } }));
    setPending(false);
    if (!result.ok) {
      const known = errorCopy(t, result.error.code);
      setError(known === t.errors.action || result.error.code === "validation_error" ? copy.requestError : known);
      return;
    }
    setConfirming(false);
    setOpen(false);
    setKey(crypto.randomUUID());
    router.replace(`${pathname}?returned=1`);
  };

  if (!items.length) {
    return <p className="text-muted">{copy.noneEligible}</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      {!open ? (
        <Button className="self-start" onClick={() => setOpen(true)}>
          {copy.request}
        </Button>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!selected.length) return;
            setConfirming(true);
          }}
        >
          <p>{copy.formHelp}</p>
          <ul className="flex flex-col gap-4">
            {items.map((item) => {
              const quantity = chosen[item.id] ?? 1;
              const checked = Boolean(chosen[item.id]);
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-4">
                  <label className="flex min-h-11 min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => {
                        setChosen((current) => {
                          const next = { ...current };
                          if (event.target.checked) next[item.id] = Math.min(quantity, item.quantity);
                          else delete next[item.id];
                          return next;
                        });
                      }}
                    />
                    <span className="wrap-anywhere">{copy.choose(item.name)}</span>
                  </label>
                  <QuantityPicker
                    value={checked ? quantity : 1}
                    max={item.quantity}
                    disabled={!checked}
                    label={`${t.product.quantity}, ${item.name}`}
                    onChange={(value) => setChosen((current) => ({ ...current, [item.id]: Math.min(value, item.quantity) }))}
                  />
                </li>
              );
            })}
          </ul>
          {reasons.length > 0 && (
            <div className="flex min-w-0 flex-col gap-2">
              <label htmlFor="return-reason" className="text-label font-semibold">
                {copy.reason}
              </label>
              <select id="return-reason" className={inputClass} value={reason} onChange={(event) => setReason(event.target.value)}>
                <option value=""></option>
                {reasons.map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-2">
            <label htmlFor="return-note" className="text-label font-semibold">
              {copy.note}
            </label>
            <textarea id="return-note" className={inputClass} rows={3} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} />
          </div>
          <Button type="submit" variant="primary" className="self-start" disabled={!selected.length}>
            {copy.request}
          </Button>
        </form>
      )}
      <ConfirmDialog
        open={confirming}
        title={copy.request}
        body={copy.confirm(count)}
        confirmLabel={pending ? copy.requesting : copy.request}
        keepLabel={copy.keep}
        pending={pending}
        onConfirm={submit}
        onClose={() => {
          if (pending) return;
          setConfirming(false);
          setError(null);
        }}
      >
        {error && <Banner>{error}</Banner>}
      </ConfirmDialog>
    </div>
  );
}
