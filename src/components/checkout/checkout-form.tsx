"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Cart, PaymentMethod, Requirement, SavedAddress } from "@ecom/sdk/types";
import { addressLines, addressTitle, pickupLines, signInHref } from "@/lib/account";
import { DiscountCodes, type CodeWriter } from "@/components/cart/discount-codes";
import { OrderLines } from "@/components/order/lines";
import { OrderTotals } from "@/components/order/totals";
import { Banner, Button, Card, Field, Skeleton } from "@/components/ui";
import { networkError } from "@/contexts/cart";
import { cartMayDiffer } from "@/lib/checkout/codes";
import { useStore } from "@/contexts/store";
import { errorCopy, type Messages } from "@/i18n";
import { loadPickupLocations, placeOrder, reloadCheckout, saveCheckout, saveDelivery, type PickupOption } from "@/lib/actions/checkout";
import {
  ADDRESS_FIELDS,
  addressErrors,
  addressPatch,
  cartValues,
  cleanAddress,
  deliveryChoice,
  digitalOnly,
  emailValid,
  hasDigital,
  neededSections,
  offeredRates,
  SAVED_SECTIONS,
  sectionValid,
  sectionValue,
  serverFieldErrors,
  shipments,
  unsavedSections,
  type AddressForm,
  type CheckoutValues,
  type SavedSection,
} from "@/lib/checkout/input";
import { cartProblems, isHosted, openRequirements, paymentState, sectionFor, type CheckoutSection } from "@/lib/checkout/requirements";
import { amountDueBeforePayment, formatMoney, isZero, toMinor } from "@/lib/utils/money";
import { applyStoreCredit, removeStoreCredit } from "@/lib/actions/checkout";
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

const saves: Record<SavedSection, (cart: Cart, values: CheckoutValues) => Promise<ActionResult<Cart>>> = {
  email: (cart, v) => saveCheckout(cart.id, { email: v.email.trim() }),
  pickup: (cart, v) => saveCheckout(cart.id, { preferred_stock_location_id: v.pickup || null }),
  address: (cart, v) => saveCheckout(cart.id, { shipping_address: addressPatch(v.address) }),
  delivery: (cart, v) => {
    const saved = cartValues(cart).delivery;
    const changed = Object.entries(v.delivery).filter(([id, rate]) => saved[id] !== rate);
    return saveDelivery(cart.id, changed.map(([id, rate]) => ({ id, selected_delivery_rate_id: rate })));
  },
};

const staleRates = new Set(["delivery_unavailable", "rate_not_on_fulfillment", "not_found"]);

const calendarDate = (date: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

const localSection: Partial<Record<CheckoutSection, SavedSection>> = { contact: "email", address: "address", delivery: "delivery" };
const filledLocally = new Set(["email_required", "ship_address_required", "delivery_method_required", "delivery_unavailable", "pickup_location_required"]);

interface Failure {
  value: string;
  error: ActionError;
}

function addressForm(cart: Cart, country: string): AddressForm {
  const saved = cartValues(cart).address;
  return cart.shipping_address ? saved : { ...saved, country_code: country.toUpperCase() };
}

const sameAddress = (a: AddressForm, b: SavedAddress) => JSON.stringify(cleanAddress(a)) === JSON.stringify(cleanAddress(b));

export interface CheckoutAccount {
  email: string;
  /** Undefined when the saved addresses could not be loaded. */
  addresses?: SavedAddress[];
  /** Remaining store credit in the cart currency. Undefined when the balance could not be loaded. */
  storeCredit?: string;
}

export function CheckoutForm({
  initial,
  paymentMethods,
  paymentError,
  country,
  account,
  pickupOffered = false,
  productBase,
}: {
  account?: CheckoutAccount;
  pickupOffered?: boolean;
  initial: Cart;
  /** Undefined when the methods could not be loaded. */
  paymentMethods?: PaymentMethod[];
  paymentError?: "failed" | "returned";
  country: string;
  productBase?: string;
}) {
  const { base, locale, t } = useStore();
  const router = useRouter();
  const [cart, setCartState] = useState(initial);
  const book = account?.addresses ?? [];
  const [savedId, setSavedId] = useState(() => {
    const current = initial.shipping_address ? cleanAddress(initial.shipping_address) : undefined;
    const match = current ? book.find((a) => sameAddress(current, a)) : (book.find((a) => a.is_default_shipping) ?? book[0]);
    return match?.id ?? "";
  });
  const savedRef = useRef(savedId);
  const [values, setValuesState] = useState<CheckoutValues>(() => {
    const saved = book.find((a) => a.id === savedId);
    return {
      email: account?.email ?? initial.email ?? "",
      address: saved ? cleanAddress(saved) : addressForm(initial, country),
      delivery: deliveryChoice(initial),
      pickup: cartValues(initial).pickup,
    };
  });
  const draft = useRef<AddressForm | null>(null);
  const [locations, setLocations] = useState<PickupOption[] | "loading" | "error">("loading");
  const locationsRef = useRef<PickupOption[]>([]);
  const lastPickup = useRef(values.pickup ?? "");
  const loading = useRef(0);
  const [chosenMethod, setPayWith] = useState("");
  const payWith = chosenMethod || (paymentMethods?.length === 1 ? paymentMethods[0].id : "");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(0);
  const [placing, setPlacing] = useState(false);
  const [coding, setCoding] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [failures, setFailuresState] = useState<Partial<Record<SavedSection, Failure>>>({});
  // Saves read these refs so edits made while one is pending are picked up next.
  const cartRef = useRef(initial);
  const poDraft = useRef<string | undefined>(undefined);
  const valuesRef = useRef(values);
  const failuresRef = useRef(failures);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const submission = useRef<string | null>(null);
  const busy = useRef(false);

  const setCart = (next: Cart, chosen = valuesRef.current.delivery) => {
    // A later cart refresh must not drop a purchase-order number that has not been saved yet.
    if (poDraft.current !== undefined && next.po_number !== poDraft.current) next = { ...next, po_number: poDraft.current };
    cartRef.current = next;
    setCartState(next);
    setStale(false);
    const delivery = deliveryChoice(next, chosen);
    const updated = { ...valuesRef.current, delivery };
    if (sectionValue("delivery", updated) !== sectionValue("delivery", valuesRef.current)) {
      valuesRef.current = updated;
      setValuesState(updated);
    }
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
          // Rates belong to the saved address or pickup location.
          if (s === "delivery" && (unsaved.includes("address") || unsaved.includes("pickup") || now.pickup === "")) return false;
          if (s === "address" && unsaved.includes("pickup")) return false;
          return retry || failuresRef.current[s]?.value !== value;
        });
        if (!section) break;
        const value = sectionValue(section, now);
        tried.set(section, value);
        const saved = section === "address" ? book.find((a) => a.id === savedRef.current && sameAddress(now.address, a)) : undefined;
        const spot = section === "pickup" && now.pickup ? locationsRef.current.find((l) => l.id === now.pickup) : undefined;
        // Several pickup methods at one location stay a choice for the shopper.
        const methodId = spot && (spot.methodIds.find((m) => m === cartRef.current.delivery_method_id) ?? (spot.methodIds.length === 1 ? spot.methodIds[0] : undefined));
        const result = await attempt(
          saved ? saveCheckout(cartRef.current.id, { shipping_address_id: saved.id })
          : spot && methodId ? saveCheckout(cartRef.current.id, { preferred_stock_location_id: spot.id, delivery_method_id: methodId })
          : saves[section](cartRef.current, now),
        );
        if (result.ok) {
          setCart(result.data);
          if (unsavedSections(result.data, valuesRef.current).includes(section) && sectionValue(section, valuesRef.current) === value) {
            setFailure(section, { value, error: { ...networkError, code: "checkout_unsaved" } });
          } else {
            setFailure(section);
          }
        } else if (section === "delivery" && staleRates.has(result.error.code)) {
          const fresh = await attempt(reloadCheckout(initial.id));
          if (!fresh.ok) {
            setFailure(section, { value, error: result.error });
            continue;
          }
          // Ask for a new choice from the rates the kernel offers now.
          setCart(fresh.data, {});
          setFailure(section);
          setError({ ...result.error, code: "delivery_unavailable" });
          break;
        } else {
          setFailure(section, { value, error: result.error });
          // Stock only a pickup location holds cannot ship, so the pickup choice comes next.
          if (section === "address" && result.error.code === "out_of_stock" && pickupOffered && valuesRef.current.pickup == null) chooseMode(true);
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
      else setStale(true);
    }));

  const changeCode: CodeWriter = (call) => {
    if (busy.current) return Promise.resolve({ ok: false, error: { ...networkError, code: "completion_in_progress" } });
    setCoding(true);
    setError(null);
    // Codes are judged against the details on the form.
    void flush(false);
    setSaving((n) => n + 1);
    const done = queue.current.then(async () => {
      const result = await attempt(call());
      if (result.ok) setCart(result.data);
      else if (cartMayDiffer(result.error.code)) {
        const fresh = await attempt(reloadCheckout(initial.id));
        if (fresh.ok) setCart(fresh.data);
        else setStale(true);
      }
      setSaving((n) => n - 1);
      setCoding(false);
      return result;
    });
    queue.current = done.then(() => undefined);
    return done;
  };

  const chooseAddress = (id: string) => {
    if (!savedRef.current) draft.current = valuesRef.current.address;
    savedRef.current = id;
    setSavedId(id);
    const saved = book.find((a) => a.id === id);
    edit({ address: saved ? cleanAddress(saved) : (draft.current ?? cleanAddress({ country_code: country })) });
    void flush(false);
  };

  const loadLocations = async () => {
    const turn = ++loading.current;
    setLocations("loading");
    const result = await attempt(loadPickupLocations(initial.id));
    if (turn !== loading.current) return;
    if (!result.ok) return setLocations("error");
    locationsRef.current = result.data;
    setLocations(result.data);
    const chosen = valuesRef.current.pickup;
    if (chosen == null) return;
    const kept = result.data.some((l) => l.id === chosen) ? chosen : result.data.length === 1 ? result.data[0].id : "";
    if (kept !== chosen) {
      lastPickup.current = kept;
      edit({ pickup: kept });
      void flush(false);
    }
  };

  const chooseMode = (collect: boolean) => {
    // A refused pickup switch leaves the saved address as it was.
    if (!collect) setFailure("pickup");
    edit({ pickup: collect ? lastPickup.current : null });
    if (collect) void loadLocations();
    void flush(false);
  };

  const chooseLocation = (id: string) => {
    lastPickup.current = id;
    edit({ pickup: id });
    void flush(false);
  };

  useEffect(() => {
    if (valuesRef.current.pickup != null && !digitalOnly(initial)) void loadLocations();
  }, []);

  const { email, address, delivery, pickup } = values;
  const digital = digitalOnly(cart);
  const collecting = !digital && pickup != null;
  const state = paymentState(cart.payments);
  const unknown = state === "unknown" || error?.code === "provider_outcome_unknown";
  const owed = !isZero(cart.amount_due);
  const resuming = cart.payments.some((p) => p.status === "pending" || p.status === "completed");
  const fieldErrors = addressErrors(address);
  const method = paymentMethods?.find((m) => m.id === payWith);
  const hosted = owed && !resuming && method !== undefined && isHosted(method);

  // Coming back from the payment page can restore this page as it was left.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted && busy.current) window.location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  // Save valid input shortly after typing.
  useEffect(() => {
    if (!unsavedSections(cartRef.current, values).some((s) => sectionValid(s, values))) return;
    const timer = setTimeout(() => void flush(false), 500);
    return () => clearTimeout(timer);
  }, [values]);

  const problems = cartProblems(cart);
  const valid = neededSections(cart, values).every((s) => sectionValid(s, values));
  const located = !collecting || (resuming && Boolean(pickup) && pickup === cart.preferred_stock_location_id) || (Array.isArray(locations) && locations.some((l) => l.id === pickup));
  const ready = valid && located && (!owed || Boolean(payWith)) && !problems.length && !cart.totals_stale && !coding && !stale && state !== "processing";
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
  if (!digital && !collecting && !sectionValid("address", values)) missing.address = t.requirements.ship_address_required;
  if (collecting && !located) missing.delivery = t.requirements.pickup_location_required;
  else if (!digital && !sectionValid("delivery", values)) missing.delivery = t.requirements.delivery_method_required;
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
    const seenRates = offeredRates(cartRef.current);
    const seenChoice = sectionValue("delivery", valuesRef.current);
    const stop = (err?: ActionError) => {
      if (err) setError(err);
      setPlacing(false);
      busy.current = false;
    };

    if (Object.keys(failuresRef.current).length) await refresh();
    if (cartRef.current.po_number_required) {
      const po = poDraft.current ?? cartRef.current.po_number ?? "";
      const saved = await attempt(saveCheckout(cartRef.current.id, { po_number: po }));
      if (!saved.ok) return stop(saved.error);
      if ((saved.data.po_number ?? "") === po.trim()) poDraft.current = undefined;
      setCart(saved.data);
    }
    await flush(true);
    // An edit that landed just after the flush settled still needs saving.
    while (unsavedSections(cartRef.current, valuesRef.current).some((s) => !failuresRef.current[s] && sectionValid(s, valuesRef.current))) {
      await flush(false);
    }
    const shown = valuesRef.current;
    const current = cartRef.current;
    const ratesChanged = offeredRates(current) !== seenRates || sectionValue("delivery", shown) !== seenChoice;
    if (ratesChanged && !failuresRef.current.address && !failuresRef.current.pickup) return stop({ ...networkError, code: "cart_changed" });
    if (!neededSections(current, shown).every((s) => sectionValid(s, shown)) || unsavedSections(current, shown).length) return stop();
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
          ...(digitalOnly(current) ? {} : shown.pickup ? { pickup_location_id: shown.pickup } : { shipping_address: addressPatch(shown.address) }),
          delivery_rates: shown.delivery,
        },
        paymentMethodId: payWith || undefined,
        expectedTotal: current.total,
        expectedAmountDue: amountDueBeforePayment(current),
        submissionKey: submission.current,
      }),
    );
    if (result.ok) {
      // The CSP limits form-action to this origin, so the payment page is opened by navigation.
      if ("redirectUrl" in result.data) window.location.assign(result.data.redirectUrl);
      else router.replace(`${base}/order-placed/${result.data.orderId}`);
      return;
    }
    // Only an unanswered submission may still have landed, so retry that one with the same key.
    if (!["network_error", "internal_error", "idempotency_key_in_progress", "completion_in_progress"].includes(result.error.code)) {
      submission.current = null;
    }
    if (result.error.code === "invalid_token") return stop(result.error);
    await refresh();
    stop(result.error);
  }

  const cartOnly = problems.length > 0 && (error?.code === "out_of_stock" || error?.code === "checkout_incomplete");
  const bannerCodes = [...new Set(activeFailures.map((f) => f.code))];
  if (error && !cartOnly && !bannerCodes.includes(error.code)) bannerCodes.push(error.code);

  const addressValid = sectionValid("address", values);
  const unsaved = unsavedSections(cart, values);
  const destination = collecting ? "pickup" : "address";
  const placed = collecting ? Boolean(pickup) : addressValid;
  const addressPending = placed && (unsaved.includes(destination) || unsaved.includes("pickup"));
  const addressFailed = addressPending && (["pickup", destination] as SavedSection[]).some((s) => unsaved.includes(s) && failures[s]?.value === sectionValue(s, values));
  const deliveryPending =
    placed && !addressPending && unsaved.includes("delivery") && sectionValid("delivery", values) &&
    failures.delivery?.value !== sectionValue("delivery", values);
  const parcels = shipments(cart);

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
            {account && emailValid(account.email) ? (
              <div className="flex flex-col gap-2">
                <p className="text-label font-semibold">{t.checkout.email}</p>
                <p className="wrap-anywhere">{account.email}</p>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {!account && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-label text-muted">{t.checkout.guest}</p>
                    <Link href={signInHref(base, `${base}/checkout/${initial.id}`)} className="inline-flex min-h-11 items-center font-semibold underline">
                      {t.checkout.signIn}
                    </Link>
                  </div>
                )}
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
              </div>
            )}
            {cart.po_number_required && (
              <Field
                id="po_number"
                label={t.checkout.poNumber}
                maxLength={64}
                value={cart.po_number ?? ""}
                onChange={(e) => {
                  poDraft.current = e.target.value;
                  setCart({ ...cartRef.current, po_number: e.target.value });
                }}
                onBlur={() =>
                  void saveCheckout(cart.id, { po_number: poDraft.current ?? cartRef.current.po_number ?? "" }).then((result) => {
                    if (!result.ok) return;
                    if ((result.data.po_number ?? "") === (poDraft.current ?? "").trim()) poDraft.current = undefined;
                    setCart(result.data);
                  })
                }
              />
            )}
          </Section>
          {digital && (
            <Card>
              <p>{t.checkout.digitalDelivery}</p>
            </Card>
          )}
          {!digital && (pickupOffered || collecting) && (
            <Section title={t.checkout.mode}>
              <div className="flex flex-col gap-2">
                <Choice name="delivery-mode" checked={!collecting} onSelect={() => chooseMode(false)} label={t.checkout.ship} />
                <Choice name="delivery-mode" checked={collecting} onSelect={() => chooseMode(true)} label={t.checkout.collect} />
              </div>
            </Section>
          )}
          {collecting && (
            <Section title={t.account.pickup} busy={locations === "loading" || (saving > 0 && addressPending && !addressFailed)}>
              {locations === "loading" ? (
                <div role="status" className="flex flex-col gap-2">
                  <Skeleton className="h-16" />
                  <p className="text-label text-muted">{t.checkout.loadingPickup}</p>
                </div>
              ) : locations === "error" ? (
                <div className="flex flex-col gap-4">
                  <Banner>{t.checkout.pickupError}</Banner>
                  <Button className="self-start" onClick={() => void loadLocations()}>{t.checkout.retryPickup}</Button>
                </div>
              ) : locations.length ? (
                <div className="flex flex-col gap-2">
                  <p className="text-label text-muted">{t.checkout.pickupHelp}</p>
                  {locations.map((l) => (
                    <Choice key={l.id} name="pickup-location" checked={pickup === l.id} onSelect={() => chooseLocation(l.id)} label={l.name}>
                      {pickupLines(l).length > 0 && <span className="text-label wrap-anywhere text-muted">{pickupLines(l).join(", ")}</span>}
                      {l.pickup_instructions && <span className="text-label wrap-anywhere whitespace-pre-line text-muted">{l.pickup_instructions}</span>}
                    </Choice>
                  ))}
                </div>
              ) : (
                <div role="status" className="flex flex-col gap-2">
                  <p className="font-semibold">{t.empty.pickup[0]}</p>
                  <p className="text-muted">{t.empty.pickup[1]}</p>
                </div>
              )}
            </Section>
          )}
          {!digital && !collecting && (
          <Section title={t.checkout.address}>
            {account && !account.addresses && (
              <div className="mb-4">
                <Banner>{t.checkout.savedError}</Banner>
              </div>
            )}
            {book.length > 0 && (
              <fieldset className="mb-4 flex min-w-0 flex-col gap-2">
                <legend className="sr-only">{t.checkout.savedAddresses}</legend>
                <p className="text-label text-muted">{t.checkout.savedHelp}</p>
                {book.map((a) => (
                  <Choice key={a.id} name="saved-address" checked={savedId === a.id} onSelect={() => chooseAddress(a.id)} label={addressTitle(a)}>
                    <span className="text-label wrap-anywhere text-muted">{addressLines(a).slice(a.label ? 0 : 1).join(", ")}</span>
                  </Choice>
                ))}
                <Choice name="saved-address" checked={!savedId} onSelect={() => chooseAddress("")} label={t.checkout.newAddress} />
              </fieldset>
            )}
            {(!savedId || !addressValid || ADDRESS_FIELDS.some((f) => inputErrors[f])) && (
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
                        onChange={(e) => {
                          // Editing a saved address makes it a new one.
                          savedRef.current = "";
                          setSavedId("");
                          edit({ address: { ...valuesRef.current.address, [field]: e.target.value } });
                        }}
                        onBlur={() => {
                          setTouched((s) => ({ ...s, [field]: true }));
                          void flush(false);
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </Section>
          )}
          {!digital && (
          <Section title={t.checkout.delivery} busy={saving > 0 && ((addressPending && !addressFailed) || deliveryPending)}>
            {!placed ? (
              <p className="text-muted">{collecting ? t.checkout.deliveryNeedsPickup : t.checkout.deliveryNeedsAddress}</p>
            ) : addressFailed ? (
              <div className="flex flex-col gap-4">
                <Banner>{t.checkout.deliveryError}</Banner>
                <Button className="self-start" onClick={() => void refresh().then(() => flush(true))} disabled={saving > 0}>
                  {t.checkout.retryDelivery}
                </Button>
              </div>
            ) : addressPending ? (
              <div role="status" className="flex flex-col gap-2">
                <Skeleton className="h-16" />
                <p className="text-label text-muted">{t.checkout.loadingDelivery}</p>
              </div>
            ) : parcels.length ? (
              <div className="flex flex-col gap-4">
                {parcels.map((parcel, index) => {
                  const name = `delivery-${parcel.id}`;
                  const rates = parcel.delivery_rates.map((rate) => (
                    <Choice
                      key={rate.id}
                      name={name}
                      checked={delivery[parcel.id] === rate.id}
                      error={delivery[parcel.id] === rate.id ? inputErrors.selected_delivery_rate_id : undefined}
                      onSelect={() => {
                        edit({ delivery: { ...valuesRef.current.delivery, [parcel.id]: rate.id } });
                        void flush(false);
                      }}
                      label={rate.name}
                    >
                      <span className="text-label text-muted">
                        {isZero(rate.total) ? t.checkout.free : <span className="tabular-nums">{formatMoney(rate.total, parcel.currency, locale)}</span>}
                      </span>
                      {rate.estimated_delivery_date && (
                        <time dateTime={rate.estimated_delivery_date} className="text-label text-muted">
                          {t.checkout.estimatedDelivery(calendarDate(rate.estimated_delivery_date, locale))}
                        </time>
                      )}
                    </Choice>
                  ));
                  if (parcels.length === 1) {
                    return <div key={parcel.id} className="flex flex-col gap-2">{rates}</div>;
                  }
                  return (
                    <fieldset key={parcel.id} className="flex min-w-0 flex-col gap-2">
                      <legend className="mb-2 text-label font-semibold">{t.checkout.shipment(index + 1, parcels.length)}</legend>
                      {rates}
                    </fieldset>
                  );
                })}
              </div>
            ) : (
              <div role="status" className="flex flex-col gap-2">
                <p className="font-semibold">{(collecting ? t.empty.pickupDelivery : t.empty.delivery)[0]}</p>
                <p className="text-muted">{(collecting ? t.empty.pickupDelivery : t.empty.delivery)[1]}</p>
              </div>
            )}
            {hasDigital(cart) && <p className="mt-4 text-label text-muted">{t.checkout.digitalDelivery}</p>}
          </Section>
          )}
          <Section title={t.checkout.payment}>
            <div className="flex flex-col gap-4">
              {paymentError && <Banner>{t.payment[paymentError]}</Banner>}
              {!owed && !resuming ? (
                <p role="status">{t.checkout.nothingToPay}</p>
              ) : !paymentMethods ? (
                <>
                  <Banner>{t.payment.loadError}</Banner>
                  <Button className="self-start" onClick={() => router.refresh()}>{t.payment.retry}</Button>
                </>
              ) : paymentMethods.length ? (
                <div className="flex flex-col gap-2">
                  {paymentMethods.map((m) => (
                    <Choice
                      key={m.id}
                      name="payment"
                      checked={payWith === m.id}
                      error={payWith === m.id ? inputErrors.payment_method_id : undefined}
                      onSelect={() => {
                        setPayWith(m.id);
                        setError(null);
                      }}
                      label={m.name}
                    >
                      {isHosted(m) ? (
                        <>
                          {m.description && <span className="text-label wrap-anywhere text-muted">{m.description}</span>}
                          <span className="text-label text-muted">{t.payment.hostedHelp}</span>
                        </>
                      ) : (
                        <span className="text-label text-muted">{m.description || t.checkout.payLaterHelp}</span>
                      )}
                    </Choice>
                  ))}
                </div>
              ) : (
                <div role="status" className="flex flex-col gap-2">
                  <p className="font-semibold">{t.empty.payment[0]}</p>
                  <p className="text-muted">{t.empty.payment[1]}</p>
                </div>
              )}
            </div>
          </Section>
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
                    {code === "insufficient_store_credit" && ` ${t.totals.amount_due}: ${formatMoney(cart.amount_due, cart.currency, locale)}`}{" "}
                    {["out_of_stock", "not_orderable"].includes(code) && <CartLink base={base} t={t} />}
                  </Banner>
                ))
              )}
              <Button type="submit" variant="primary" className="w-full" disabled={placing || !ready}>
                {placing ? (hosted ? t.payment.opening : t.checkout.placing) : cart.totals_stale ? t.totals.updating : hosted ? t.payment.continue : t.checkout.place}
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
        <OrderLines lines={cart.items} currency={cart.currency} locale={locale} base={base} productBase={productBase} />
        <DiscountCodes cart={cart} write={changeCode} disabled={unknown || placing || state === "processing"} />
        {account && isZero(cart.gift_card_total || "0") && !cart.discount_codes.some((c) => c.kind === "gift_card") && (account.storeCredit === undefined || !isZero(account.storeCredit) || !isZero(cart.store_credit_total || "0")) && (
          <StoreCreditToggle
            cart={cart}
            available={account.storeCredit}
            write={changeCode}
            disabled={unknown || placing || coding || state === "processing"}
          />
        )}
        {cart.totals_stale ? <p className="text-muted">{t.totals.updating}</p> : <OrderTotals totals={cart} locale={locale} t={t} updating={coding} />}
        {stale && <Banner>{t.totals.error}</Banner>}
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

function Section({ title, busy, children }: { title: string; busy?: boolean; children: ReactNode }) {
  return (
    <fieldset aria-busy={busy || undefined} className="min-w-0 rounded-lg border border-border bg-surface p-4">
      <legend className="float-left mb-4 w-full text-heading font-semibold">{title}</legend>
      <div className="clear-both">{children}</div>
    </fieldset>
  );
}

function Choice({ name, checked, error, onSelect, label, children }: { name: string; checked: boolean; error?: string; onSelect: () => void; label: string; children?: ReactNode }) {
  return (
    <label className={`flex min-h-11 cursor-pointer items-start gap-4 rounded-md border p-4 ${checked ? "border-foreground" : "border-border"}`}>
      <input type="radio" name={name} autoComplete="off" checked={checked} onChange={onSelect} aria-invalid={error ? true : undefined} aria-describedby={error ? `${name}-error` : undefined} className="mt-1 size-4 shrink-0 accent-foreground" />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-semibold wrap-anywhere">{label}</span>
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

function StoreCreditToggle({ cart, available, write, disabled }: { cart: Cart; available?: string; write: CodeWriter; disabled?: boolean }) {
  const { locale, t } = useStore();
  const applied = !isZero(cart.store_credit_total || "0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const running = useRef(false);

  async function toggle(on: boolean) {
    if (running.current || disabled) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    const result = await write(() => (on ? applyStoreCredit : removeStoreCredit)(cart.id));
    running.current = false;
    setBusy(false);
    if (!result.ok) setError(t.checkout.storeCreditError);
  }

  if (available !== undefined && isZero(available) && !applied) {
    return <p className="text-label text-muted">{t.checkout.storeCreditNone}</p>;
  }

  return (
    <div className="flex flex-col gap-2">
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          checked={applied}
          disabled={disabled || busy || available === undefined}
          onChange={(event) => void toggle(event.target.checked)}
        />
        <span>{busy ? t.checkout.storeCreditApplying : t.checkout.storeCredit}</span>
      </label>
      {available !== undefined && (
        <p className="text-label text-muted">{t.checkout.storeCreditBalance(formatMoney(available, cart.currency, locale))}</p>
      )}
      {available === undefined && <Banner>{t.checkout.storeCreditError}</Banner>}
      {error && <Banner>{error}</Banner>}
    </div>
  );
}
