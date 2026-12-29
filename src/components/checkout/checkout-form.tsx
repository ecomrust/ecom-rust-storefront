"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Cart, DeliveryMethod, PaymentMethod, Requirement } from "@ecom/sdk/types";
import { OrderLines } from "@/components/order/lines";
import { OrderTotals } from "@/components/order/totals";
import { Banner, Button, Field } from "@/components/ui";
import { networkError } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { errorCopy, type Messages } from "@/i18n";
import { placeOrder, reloadCheckout, saveCheckout, type CheckoutPatch } from "@/lib/actions/checkout";
import { ADDRESS_FIELDS, addressErrors, emailValid, type AddressForm } from "@/lib/checkout/input";
import { openRequirements, paymentState, sectionFor, type CheckoutSection } from "@/lib/checkout/requirements";
import { formatMoney, isZero } from "@/lib/utils/money";
import type { ActionError, ActionResult } from "@/types/action";

const attempt = <T,>(call: Promise<ActionResult<T>>): Promise<ActionResult<T>> =>
  call.catch(() => ({ ok: false, error: networkError }));

const AUTOCOMPLETE: Record<keyof AddressForm, string> = {
  first_name: "shipping given-name",
  last_name: "shipping family-name",
  address1: "shipping address-line1",
  address2: "shipping address-line2",
  city: "shipping address-level2",
  state_code: "shipping address-level1",
  postal_code: "shipping postal-code",
  country_code: "shipping country",
};

export function CheckoutForm({
  initial,
  deliveryMethods,
  paymentMethod,
  country,
}: {
  initial: Cart;
  deliveryMethods: DeliveryMethod[];
  paymentMethod?: PaymentMethod;
  country: string;
}) {
  const { base, locale, t } = useStore();
  const router = useRouter();
  const [cart, setCart] = useState(initial);
  const [email, setEmail] = useState(initial.email ?? "");
  const [address, setAddress] = useState<AddressForm>(() => {
    const saved = initial.shipping_address;
    return Object.fromEntries(
      ADDRESS_FIELDS.map((f) => [f, saved?.[f] ?? (f === "country_code" ? country.toUpperCase() : "")]),
    ) as AddressForm;
  });
  const [delivery, setDelivery] = useState(initial.delivery_method_id ?? "");
  const [payWith, setPayWith] = useState(paymentMethod?.id ?? "");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(0);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const lastSent = useRef<Record<string, string>>({
    email: JSON.stringify({ email: initial.email ?? "" }),
    address: JSON.stringify({ shipping_address: cleanAddress(address) }),
  });
  const submission = useRef<string | null>(null);
  const busy = useRef(false);

  const state = paymentState(cart.payments);
  const unknown = state === "unknown" || error?.code === "provider_outcome_unknown";
  const owed = !isZero(cart.total);
  const fieldErrors = addressErrors(address);
  const validEmail = emailValid(email);
  const validAddress = Object.keys(fieldErrors).length === 0;

  function save(kind: string, patch: CheckoutPatch) {
    const body = JSON.stringify(patch);
    if (lastSent.current[kind] === body) return;
    lastSent.current[kind] = body;
    setSaving((n) => n + 1);
    queue.current = queue.current.then(async () => {
      const result = await attempt(saveCheckout(initial.id, patch));
      setSaving((n) => n - 1);
      if (result.ok) {
        setCart(result.data);
        setError(null);
      } else {
        delete lastSent.current[kind];
        setError(result.error);
      }
    });
  }

  const addressPatch = { shipping_address: cleanAddress(address) };
  const saveEmail = () => validEmail && save("email", { email: email.trim() });
  const saveAddress = () => validAddress && save("address", addressPatch);
  const [dirty, setDirty] = useState(false);

  // Save valid input shortly after typing, so Place order does not wait for a blur.
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => {
      saveEmail();
      saveAddress();
      setDirty(false);
    }, 500);
    return () => clearTimeout(timer);
  });

  const problems = openRequirements(cart).filter((r) => sectionFor(r) === "cart");
  const reported = error?.code === "checkout_incomplete" ? (error.details.requirements as Requirement[] | undefined) : undefined;
  const missing: Partial<Record<CheckoutSection, string>> = {};
  for (const r of [...(reported ?? []), ...openRequirements(cart)]) {
    const section = sectionFor(r);
    if (section !== "cart") missing[section] ??= t.requirements[r.code] ?? errorCopy(t, r.code);
  }
  if (!missing.contact && !validEmail) missing.contact = t.requirements.email_required;
  if (!missing.address && !validAddress) missing.address = t.requirements.ship_address_required;
  if (owed && !payWith) missing.payment ??= t.requirements.payment_required;

  // The cart banners above already explain these.
  const cartOnly = problems.length > 0 && (error?.code === "out_of_stock" || (error?.code === "checkout_incomplete" && !Object.keys(missing).length));

  const ready = !Object.keys(missing).length && !problems.length && !saving && !dirty && !cart.totals_stale && state !== "processing";

  async function submit() {
    if (busy.current || !ready) return;
    busy.current = true;
    setPlacing(true);
    setError(null);
    await queue.current;
    submission.current ??= crypto.randomUUID();
    const result = await attempt(
      placeOrder({
        cartId: cart.id,
        paymentMethodId: payWith || undefined,
        expectedTotal: cart.total,
        submissionKey: submission.current,
      }),
    );
    if (result.ok) {
      router.replace(`${base}/order-placed/${result.data.orderId}`);
      return;
    }
    // Only an unanswered submission may still have landed, so retry that one with the same key.
    if (!["network_error", "internal_error", "idempotency_key_in_progress", "completion_in_progress"].includes(result.error.code)) {
      submission.current = null;
    }
    const fresh = await attempt(reloadCheckout(cart.id));
    if (fresh.ok) setCart(fresh.data);
    setError(result.error);
    setPlacing(false);
    busy.current = false;
  }

  const deliveryChoice = deliveryMethods.filter((m) => m.id === initial.delivery_method_id);
  const offered = deliveryChoice.length ? deliveryChoice : deliveryMethods.filter((m) => m.is_default).slice(0, 1);
  const deliveryOptions = offered.length ? offered : deliveryMethods.slice(0, 1);

  return (
    <div className="grid items-start gap-8 md:grid-cols-[minmax(0,640px)_minmax(280px,1fr)]">
      <form
        noValidate
        className="flex min-w-0 flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <fieldset disabled={unknown || placing} className="flex min-w-0 flex-col gap-6">
          <legend className="sr-only">{t.checkout.title}</legend>
          <Section title={t.checkout.contact}>
            <Field
              id="email"
              type="email"
              label={t.checkout.email}
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              error={touched.email && !validEmail ? t.checkout.invalid.email : undefined}
              onChange={(e) => {
                setEmail(e.target.value);
                setDirty(true);
              }}
              onBlur={() => {
                setTouched((s) => ({ ...s, email: true }));
                saveEmail();
                saveAddress();
                setDirty(false);
              }}
            />
          </Section>
          <Section title={t.checkout.address}>
            <div className="grid gap-4 sm:grid-cols-2">
              {ADDRESS_FIELDS.map((field) => {
                const problem = touched[field] ? fieldErrors[field] : undefined;
                return (
                  <div key={field} className={field.startsWith("address") ? "sm:col-span-2" : "min-w-0"}>
                    <Field
                      id={field}
                      label={t.checkout.fields[field]}
                      autoComplete={AUTOCOMPLETE[field]}
                      maxLength={field === "country_code" ? 2 : 200}
                      value={address[field]}
                      error={problem && t.checkout.invalid[problem as "required" | "country"]}
                      onChange={(e) => {
                        setAddress((a) => ({ ...a, [field]: e.target.value }));
                        setDirty(true);
                      }}
                      onBlur={() => {
                        setTouched((s) => ({ ...s, [field]: true }));
                        saveEmail();
                        saveAddress();
                        setDirty(false);
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </Section>
          <Section title={t.checkout.delivery}>
            {deliveryOptions.length ? (
              deliveryOptions.map((method) => (
                <Choice
                  key={method.id}
                  name="delivery"
                  checked={delivery === method.id}
                  onSelect={() => {
                    setDelivery(method.id);
                    save("delivery", { delivery_method_id: method.id });
                  }}
                  label={method.name}
                >
                  <span className="text-label text-muted">{t.checkout.free}</span>
                </Choice>
              ))
            ) : (
              <p className="text-destructive">{t.checkout.noDelivery}</p>
            )}
          </Section>
          {owed && (
            <Section title={t.checkout.payment}>
              {paymentMethod ? (
                <Choice name="payment" checked={payWith === paymentMethod.id} onSelect={() => setPayWith(paymentMethod.id)} label={t.checkout.payLater}>
                  <span className="text-label text-muted">{paymentMethod.description || t.checkout.payLaterHelp}</span>
                </Choice>
              ) : (
                <p className="text-destructive">{t.checkout.noPayment}</p>
              )}
            </Section>
          )}
        </fieldset>

        <div className="flex flex-col gap-4">
          {problems.map((p) => (
            <Banner key={p.code}>
              {t.requirements[p.code] ?? errorCopy(t, p.code)} <CartLink base={base} t={t} />
            </Banner>
          ))}
          {unknown ? (
            <Banner>{t.errors.provider_outcome_unknown}</Banner>
          ) : (
            <>
              {Object.keys(missing).length > 0 && (
                <div className="text-label text-muted">
                  <p>{t.checkout.missing}</p>
                  <ul className="list-disc pl-6">
                    {Object.entries(missing).map(([section, label]) => (
                      <li key={section}>{label}</li>
                    ))}
                  </ul>
                </div>
              )}
              {state === "processing" ? (
                <Banner>{t.errors.processing}</Banner>
              ) : (
                error && !cartOnly && (
                  <Banner>
                    {errorCopy(t, error.code)}
                    {error.code === "cart_changed" && ` ${t.totals.total}: ${formatMoney(cart.total, cart.currency, locale)}`}{" "}
                    {["out_of_stock", "not_orderable"].includes(error.code) && <CartLink base={base} t={t} />}
                  </Banner>
                )
              )}
              <Button type="submit" variant="primary" className="w-full" disabled={placing || !ready}>
                {placing ? t.checkout.placing : cart.totals_stale ? t.totals.updating : t.checkout.place}
              </Button>
              <p role="status" className="sr-only">
                {saving ? t.checkout.saving : ""}
              </p>
            </>
          )}
        </div>
      </form>

      <aside aria-label={t.cart.summary} className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-surface p-4 max-md:order-first">
        <h2>{t.cart.summary}</h2>
        <OrderLines lines={cart.items} currency={cart.currency} locale={locale} base={base} />
        {cart.totals_stale ? <p className="text-muted">{t.totals.updating}</p> : <OrderTotals totals={cart} locale={locale} t={t} />}
      </aside>
    </div>
  );
}

function cleanAddress(form: AddressForm) {
  return Object.fromEntries(ADDRESS_FIELDS.flatMap((f) => (form[f].trim() ? [[f, form[f].trim()]] : []))) as AddressForm;
}

function CartLink({ base, t }: { base: string; t: Messages }) {
  return (
    <Link href={`${base}/cart`} className="font-semibold underline">
      {t.checkout.returnToCart}
    </Link>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 rounded-lg border border-border bg-surface p-4">
      <legend className="float-left mb-4 w-full text-heading font-semibold">{title}</legend>
      <div className="clear-both">{children}</div>
    </fieldset>
  );
}

function Choice({ name, checked, onSelect, label, children }: { name: string; checked: boolean; onSelect: () => void; label: string; children?: ReactNode }) {
  return (
    <label className={`flex min-h-11 cursor-pointer items-start gap-4 rounded-md border p-4 ${checked ? "border-foreground" : "border-border"}`}>
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="mt-1 size-4 shrink-0 accent-foreground" />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-semibold">{label}</span>
        {children}
      </span>
    </label>
  );
}
