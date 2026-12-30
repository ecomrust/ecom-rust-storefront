"use client";

import { useRef, useState } from "react";
import type { SavedAddress } from "@ecom/sdk/types";
import { Badge, Banner, Button, Card, EmptyState, Field } from "@/components/ui";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { networkError } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { errorCopy } from "@/i18n";
import { addressTitle, isDefault } from "@/lib/account";
import { deleteAddress, saveAddress, type AddressInput } from "@/lib/actions/account";
import { ADDRESS_FIELDS, addressErrors, cleanAddress, type AddressForm } from "@/lib/checkout/input";
import type { ActionError } from "@/types/action";
import { AddressText } from "./orders";

const AUTOCOMPLETE: Record<keyof AddressForm, string> = {
  first_name: "given-name",
  last_name: "family-name",
  address1: "address-line1",
  address2: "address-line2",
  city: "address-level2",
  state_code: "address-level1",
  postal_code: "postal-code",
  country_code: "country",
};

const known = new Set(["label_taken", "invalid_token", "authentication_required", "rate_limit_exceeded", "network_error"]);

export function AddressBook({ addresses, country }: { addresses: SavedAddress[]; country: string }) {
  const { t } = useStore();
  const a = t.account;
  const [editing, setEditing] = useState<{ target: SavedAddress | "new" } | null>(null);
  const [removing, setRemoving] = useState<SavedAddress | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  async function remove() {
    if (!removing || pending) return;
    setPending(true);
    setError(null);
    const result = await deleteAddress(removing.id).catch(() => ({ ok: false as const, error: networkError }));
    setPending(false);
    if (!result.ok) return setError(result.error.code);
    setRemoving(null);
    setStatus(a.addressDeleted);
  }

  const open = (target: SavedAddress | "new") => {
    setStatus("");
    setEditing({ target });
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1>{a.addresses}</h1>
        <Button variant={editing ? "outline" : "primary"} onClick={() => open("new")}>
          {a.addAddress}
        </Button>
      </div>
      <p role="status" className={status ? "rounded-md bg-success-surface p-4 text-success" : "sr-only"}>
        {status}
      </p>
      {addresses.length ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {addresses.map((address) => (
            <li key={address.id} className="min-w-0">
              <Card className="flex h-full flex-col gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="wrap-anywhere">{addressTitle(address)}</h2>
                  {isDefault(address) && <Badge>{a.defaultBadge}</Badge>}
                </div>
                <AddressText address={address} />
                <div className="mt-auto flex flex-wrap gap-2">
                  <Button onClick={() => open(address)} aria-label={`${a.editAddress}, ${addressTitle(address)}`}>
                    {a.editAddress}
                  </Button>
                  <Button
                    variant="destructive"
                    aria-label={`${a.deleteAddress}, ${addressTitle(address)}`}
                    onClick={() => {
                      setStatus("");
                      setRemoving(address);
                    }}
                  >
                    {a.deleteAddress}
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState copy={t.empty.addresses} />
      )}
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing?.target === "new" ? a.addAddress : a.editAddress} closeLabel={a.closeForm}>
        {editing && (
          <AddressEditor
            address={editing.target === "new" ? undefined : editing.target}
            country={country}
            first={!addresses.length}
            onSaved={() => {
              // A save that finishes late closes only its own editor.
              setEditing((open) => (open === editing ? null : open));
              setStatus(a.addressSaved);
            }}
          />
        )}
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        title={a.deleteAddress}
        body={a.confirmDeleteAddress}
        confirmLabel={pending ? a.deletingAddress : a.deleteAddress}
        keepLabel={a.keepAddress}
        pending={pending}
        onConfirm={remove}
        onClose={() => {
          setRemoving(null);
          setError(null);
        }}
      >
        {error && <Banner>{errorCopy(t, error)}</Banner>}
      </ConfirmDialog>
    </>
  );
}

function AddressEditor({ address, country, first, onSaved }: {
  address?: SavedAddress;
  country: string;
  first: boolean;
  onSaved: () => void;
}) {
  const { t } = useStore();
  const a = t.account;
  const [values, setValues] = useState<AddressInput>(() => ({
    ...cleanAddress(address ?? { country_code: country }),
    label: address?.label ?? "",
    // The kernel makes the first saved address the default, so a stale empty list cannot force it.
    is_default: address ? isDefault(address) : false,
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<ActionError | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const key = useRef<string | null>(null);

  const edit = (change: Partial<AddressInput>) => {
    setValues((v) => ({ ...v, ...change }));
    key.current = null;
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([field]) => !(field in change))));
  };

  async function submit() {
    if (busy.current) return;
    const found = Object.fromEntries(
      Object.entries(addressErrors(values)).map(([field, code]) => [field, t.checkout.invalid[code as "required" | "country"]]),
    );
    setErrors(found);
    setError(null);
    const invalid = ADDRESS_FIELDS.find((f) => found[f]);
    if (invalid) return document.getElementById(`saved-${invalid}`)?.focus();
    busy.current = true;
    setPending(true);
    key.current ??= crypto.randomUUID();
    const result = await saveAddress(address?.id ?? null, values, key.current).catch(() => ({ ok: false as const, error: networkError }));
    busy.current = false;
    setPending(false);
    if (result.ok) return onSaved();
    if (result.error.code !== "network_error") key.current = null;
    const mapped = Object.fromEntries(Object.entries(result.error.fields).map(([field, messages]) => [field, messages.join(", ")]));
    if (result.error.code === "label_taken") mapped.label = errorCopy(t, "label_taken");
    setErrors(mapped);
    setError(result.error);
  }

  const blank = !address && !values.label && ADDRESS_FIELDS.every((f) => f === "country_code" || !values[f]);
  return (
    <form
      noValidate
      method="post"
      aria-busy={pending || undefined}
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {blank && <p className="text-label text-muted">{a.addressHelp}</p>}
      {error && <Banner>{known.has(error.code) ? errorCopy(t, error.code) : a.addressError}</Banner>}
      <Field id="saved-label" label={a.label} maxLength={200} value={values.label} error={errors.label} onChange={(e) => edit({ label: e.target.value })} />
      <div className="grid gap-4 sm:grid-cols-2">
        {ADDRESS_FIELDS.map((field) => (
          <div key={field} className={field.startsWith("address") ? "sm:col-span-2" : "min-w-0"}>
            <Field
              id={`saved-${field}`}
              label={t.checkout.fields[field]}
              autoComplete={AUTOCOMPLETE[field]}
              maxLength={field === "country_code" ? 2 : 200}
              value={values[field]}
              error={errors[field]}
              onChange={(e) => edit({ [field]: e.target.value })}
            />
          </div>
        ))}
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          className="size-4 shrink-0 accent-foreground"
          checked={first || values.is_default}
          disabled={first}
          onChange={(e) => edit({ is_default: e.target.checked })}
        />
        {a.defaultAddress}
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? a.savingAddress : a.saveAddress}
        </Button>
      </div>
      <p role="status" className={pending ? "text-label text-muted" : "sr-only"}>
        {pending ? a.loadingAddress : ""}
      </p>
    </form>
  );
}
