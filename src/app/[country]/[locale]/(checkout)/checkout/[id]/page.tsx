import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CheckoutForm } from "@/components/checkout/checkout-form";
import { SessionEnded } from "@/components/checkout/session-ended";
import { messagesFor } from "@/i18n";
import { routeParams, type Region } from "@/i18n/routing";
import { clientFor } from "@/lib/api/client";
import { StoreApiError } from "@ecom/sdk";
import { readPayment, readPlaced, sessionEndedFor } from "@/lib/api/cookies";
import { digitalOnly } from "@/lib/checkout/input";
import { offeredMethods } from "@/lib/checkout/requirements";
import { getConfig } from "@/lib/config";
import { getCustomer } from "@/lib/data/account";
import { cartSurface, checkoutCart, heldCart, toClientCart } from "@/lib/data/cart";
import { fromMinor, toMinor } from "@/lib/utils/money";

export const metadata = { title: "Checkout", robots: { index: false } };

export default async function Checkout({ params, searchParams }: {
  params: Promise<Region & { id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { base, country, locale, id } = await routeParams(params);
  const t = messagesFor(locale);
  const placed = (await readPlaced()).find((entry) => entry.cart_id === id);
  if (placed) redirect(`${base}/order-placed/${placed.id}`);
  const held = await heldCart(id);
  const cookie = held;
  if (!cookie && (await sessionEndedFor(id))) return <SessionEnded base={base} t={t} />;
  if (!cookie || cookie.id !== id) notFound();

  const surface = await cartSurface(id);
  const api = clientFor(surface);
  const found = await checkoutCart(cookie, surface);
  if (!found) return <SessionEnded base={base} t={t} />;
  const cart = toClientCart(found);
  if (cart.completed_at && cart.order_id) redirect(`${base}/order-placed/${cart.order_id}`);
  if (!cart.items.length) redirect(surface === "b2b" ? `${base}/b2b/cart` : `${base}/cart`);
  const stored = await readPayment(surface);
  if (stored?.cart_id === id) {
    const session = await api.getPaymentSession(cookie, stored.session_id).catch((error) => {
      if (error instanceof StoreApiError && error.status === 404) return undefined;
      throw error;
    });
    if (session?.status === "processing" || session?.status === "completed") redirect(`${base}/confirm-payment/${id}`);
  }
  const payments = await api.listPaymentMethods(cookie).then(
    ({ data }) => offeredMethods(data, Boolean(getConfig().siteUrl)),
    (error) => {
      if (error instanceof StoreApiError) return undefined;
      throw error;
    },
  );
  // An unknown offer still shows the choice, whose locations can be retried.
  const pickup = !digitalOnly(cart) && await api.listDeliveryMethods("pickup").then(
    ({ data }) => data.some((m) => m.fulfillment_type === "pickup"),
    (error) => {
      if (error instanceof StoreApiError) return true;
      throw error;
    },
  );
  const customer = await getCustomer();
  const account = customer && (!cart.customer_id || cart.customer_id === customer.id)
    ? {
        email: customer.email,
        addresses: await api.listAddresses().then(({ data }) => data, (error) => {
          if (error instanceof StoreApiError) return undefined;
          throw error;
        }),
        storeCredit: await api.listStoreCredits({ limit: 100 }).then(
          ({ data }) => fromMinor(data.filter((row) => row.currency === cart.currency).reduce((sum, row) => sum + toMinor(row.amount_remaining), 0n)),
          (error) => {
            if (error instanceof StoreApiError) return undefined;
            throw error;
          },
        ),
      }
    : undefined;
  // Only a known code changes the copy; the query value itself is never shown.
  const { payment_error } = await searchParams;
  const paymentError = payment_error === undefined ? undefined : payment_error === "returned" ? "returned" : "failed";

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={surface === "b2b" ? `${base}/b2b/cart` : `${base}/cart`} className="w-fit text-label text-muted underline">
          {t.checkout.back}
        </Link>
        <h1>{t.checkout.title}</h1>
      </div>
      <CheckoutForm initial={cart} paymentMethods={payments} paymentError={paymentError} country={country} account={account} pickupOffered={pickup} productBase={surface === "b2b" ? `${base}/b2b/products` : undefined} />
    </div>
  );
}
