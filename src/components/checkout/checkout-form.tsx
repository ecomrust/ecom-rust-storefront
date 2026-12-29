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
import {
  ADDRESS_FIELDS,
  addressErrors,
  addressPatch,
  cartValues,
  emailValid,
  SAVED_SECTIONS,
  sectionValid,
  sectionValue,
  serverFieldErrors,
  unsavedSections,
  type AddressForm,
  type CheckoutValues,
  type SavedSection,
} from "@/lib/checkout/input";
import { cartProblems, openRequirements, paymentState, sectionFor, type CheckoutSection } from "@/lib/checkout/requirements";
import { formatMoney, isZero, toMinor } from "@/lib/utils/money";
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

const patches: Record<SavedSection, (values: CheckoutValues) => CheckoutPatch> = {
  email: (v) => ({ email: v.email.trim() }),
  address: (v) => ({ shipping_address: addressPatch(v.address) }),
  delivery: (v) => ({ delivery_method_id: v.delivery }),
};

const localSection: Partial<Record<CheckoutSection, SavedSection>> = { contact: "email", address: "address", delivery: "delivery" };
const filledLocally = new Set(["email_required", "ship_address_required", "delivery_method_required"]);

interface Failure {
  value: string;
  error: ActionError;
}

function addressForm(cart: Cart, country: string): AddressForm {
  const saved = cartValues(cart).address;
  return cart.shipping_address ? saved : { ...saved, country_code: country.toUpperCase() };
}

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
  const [cart, setCartState] = useState(initial);
  const [values, setValuesState] = useState<CheckoutValues>(() => ({
    email: initial.email ?? "",
    address: addressForm(initial, country),
    delivery: initial.delivery_method_id ?? "",
  }));
  const [payWith, setPayWith] = useState(paymentMethod?.id ?? "");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(0);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [failures, setFailuresState] = useState<Partial<Record<SavedSection, Failure>>>({});
  // Saves read these refs so edits made while one is pending are picked up next.
  const cartRef = useRef(initial);
  const valuesRef = useRef(values);
  const failuresRef = useRef(failures);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const submission = useRef<string | null>(null);
  const busy = useRef(false);

  const setCart = (next: Cart) => {
    cartRef.current = next;
    setCartState(next);
  };
  const edit = (next: Partial<CheckoutValues>) => {
    valuesRef.current = { ...valuesRef.current, ...next };
    setValuesState(valuesRef.current);
    setError(null);
  };
  const setFailure = (section: SavedSection, failure?: Failure) => {
    const next = { ...failuresRef.current };
    if (failure) next[section] = failure;
    else delete next[section];
    failuresRef.current = next;
    setFailuresState(next);
  };

  /** Saves every valid unsaved section, repeating until the kernel holds the latest form values. */
  function flush(retry: boolean) {
    setSaving((n) => n + 1);
    queue.current = queue.current.then(async () => {
      const tried = new Map<SavedSection, string>();
      for (;;) {
        const now = valuesRef.current;
        const unsaved = unsavedSections(cartRef.current, now);
        for (const section of SAVED_SECTIONS) {
          if (failuresRef.current[section] && !unsaved.includes(section)) setFailure(section);
        }
        const section = unsaved.find((s) => {
          const value = sectionValue(s, now);
          if (!sectionValid(s, now) || tried.get(s) === value) return false;
          return retry || failuresRef.current[s]?.value !== value;
        });
        if (!section) break;
        const value = sectionValue(section, now);
        tried.set(section, value);
        const result = await attempt(saveCheckout(initial.id, patches[section](now)));
        if (result.ok) {
          setCart(result.data);
          if (unsavedSections(result.data, valuesRef.current).includes(section) && sectionValue(section, valuesRef.current) === value) {
            setFailure(section, { value, error: { ...networkError, code: "checkout_unsaved" } });
          } else {
            setFailure(section);
          }
        } else {
          setFailure(section, { value, error: result.error });
        }
      }
      setSaving((n) => n - 1);
    });
    return queue.current;
  }

  const refresh = () =>
    (queue.current = queue.current.then(async () => {
      const fresh = await attempt(reloadCheckout(initial.id));
      if (fresh.ok) setCart(fresh.data);
    }));

  const { email, address, delivery } = values;
  const state = paymentState(cart.payments);
  const unknown = state === "unknown" || error?.code === "provider_outcome_unknown";
  const owed = !isZero(cart.total);
  const fieldErrors = addressErrors(address);

  // Save valid input shortly after typing.
  useEffect(() => {
    if (!unsavedSections(cartRef.current, values).some((s) => sectionValid(s, values))) return;
    const timer = setTimeout(() => void flush(false), 500);
    return () => clearTimeout(timer);
  }, [values]);

  const problems = cartProblems(cart);
  const valid = SAVED_SECTIONS.every((s) => sectionValid(s, values));
  const ready = valid && (!owed || Boolean(payWith)) && !problems.length && !cart.totals_stale && state !== "processing";
  const activeFailures = SAVED_SECTIONS.flatMap((s) => {
    const failure = failures[s];
    return failure && failure.value === sectionValue(s, values) ? [failure.error] : [];
  });
  const inputErrors = serverFieldErrors(
    Object.assign({}, ...activeFailures.map((f) => f.fields), error?.fields ?? {}),
  );

  const label = (r: Requirement) => t.requirements[r.code] ?? errorCopy(t, r.code);
  const missing: Partial<Record<CheckoutSection, string>> = {};
  if (!sectionValid("email", values)) missing.contact = t.requirements.email_required;
  if (!sectionValid("address", values)) missing.address = t.requirements.ship_address_required;
  if (!sectionValid("delivery", values)) missing.delivery = t.requirements.delivery_method_required;
  if (owed && !payWith) missing.payment = t.requirements.payment_required;
  const reported = error?.code === "checkout_incomplete" ? ((error.details.requirements as Requirement[] | undefined) ?? []) : [];
  for (const r of [...reported, ...openRequirements(cart)]) {
    const section = sectionFor(r);
    if (section === "cart" || (localSection[section] && filledLocally.has(r.code) && !reported.includes(r))) continue;
    missing[section] ??= label(r);
  }

  async function submit() {
    if (busy.current || !ready) return;
    busy.current = true;
    setPlacing(true);
    setError(null);
    const seenTotal = cartRef.current.total;
    const stop = (err?: ActionError) => {
      if (err) setError(err);
      setPlacing(false);
      busy.current = false;
    };

    if (Object.keys(failuresRef.current).length) await refresh();
    await flush(true);
    // An edit that landed just after the flush settled still needs saving.
    while (unsavedSections(cartRef.current, valuesRef.current).some((s) => !failuresRef.current[s] && sectionValid(s, valuesRef.current))) {
      await flush(false);
    }
    const shown = valuesRef.current;
    const current = cartRef.current;
    if (!SAVED_SECTIONS.every((s) => sectionValid(s, shown)) || unsavedSections(current, shown).length) return stop();
    if (toMinor(current.total) !== toMinor(seenTotal)) return stop({ ...networkError, code: "cart_changed" });
    const resuming = current.payments.some((p) => p.status === "pending" || p.status === "completed");
    if (!resuming && openRequirements(current).length) {
      return stop({ ...networkError, code: "checkout_incomplete", details: { requirements: openRequirements(current) } });
    }

    submission.current ??= crypto.randomUUID();
    const result = await attempt(
      placeOrder({
        cartId: initial.id,
        expected: {
          email: shown.email.trim(),
          shipping_address: addressPatch(shown.address),
          delivery_method_id: shown.delivery,
        },
        paymentMethodId: payWith || undefined,
        expectedTotal: current.total,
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
    await refresh();
    stop(result.error);
  }

  const cartOnly = problems.length > 0 && (error?.code === "out_of_stock" || error?.code === "checkout_incomplete");
  const bannerCodes = [...new Set(activeFailures.map((f) => f.code))];
  if (error && !cartOnly && !bannerCodes.includes(error.code)) bannerCodes.push(error.code);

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
              error={touched.email && !emailValid(email) ? t.checkout.invalid.email : inputErrors.email}
              onChange={(e) => edit({ email: e.target.value })}
              onBlur={() => {
                setTouched((s) => ({ ...s, email: true }));
                void flush(false);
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
                      error={problem ? t.checkout.invalid[problem as "required" | "country"] : inputErrors[field]}
                      onChange={(e) => edit({ address: { ...valuesRef.current.address, [field]: e.target.value } })}
                      onBlur={() => {
                        setTouched((s) => ({ ...s, [field]: true }));
                        void flush(false);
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
                  error={inputErrors.delivery_method_id}
                  onSelect={() => {
                    edit({ delivery: method.id });
                    void flush(false);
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
                <Choice
                  name="payment"
                  checked={payWith === paymentMethod.id}
                  error={inputErrors.payment_method_id}
                  onSelect={() => setPayWith(paymentMethod.id)}
                  label={t.checkout.payLater}
                >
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
              {label(p)} <CartLink base={base} t={t} />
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
                    {Object.entries(missing).map(([section, text]) => (
                      <li key={section}>{text}</li>
                    ))}
                  </ul>
                </div>
              )}
              {state === "processing" ? (
                <Banner>{t.errors.processing}</Banner>
              ) : (
                bannerCodes.map((code) => (
                  <Banner key={code}>
                    {errorCopy(t, code)}
                    {code === "cart_changed" && ` ${t.totals.total}: ${formatMoney(cart.total, cart.currency, locale)}`}{" "}
                    {["out_of_stock", "not_orderable"].includes(code) && <CartLink base={base} t={t} />}
                  </Banner>
                ))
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

function Choice({ name, checked, error, onSelect, label, children }: { name: string; checked: boolean; error?: string; onSelect: () => void; label: string; children?: ReactNode }) {
  return (
    <label className={`flex min-h-11 cursor-pointer items-start gap-4 rounded-md border p-4 ${checked ? "border-foreground" : "border-border"}`}>
      <input type="radio" name={name} checked={checked} onChange={onSelect} aria-invalid={error ? true : undefined} aria-describedby={error ? `${name}-error` : undefined} className="mt-1 size-4 shrink-0 accent-foreground" />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-semibold">{label}</span>
        {children}
        {error && (
          <span id={`${name}-error`} className="text-label text-destructive">
            {error}
          </span>
        )}
      </span>
    </label>
  );
}
