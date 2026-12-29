import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CheckoutForm } from "@/components/checkout/checkout-form";
import { messagesFor } from "@/i18n";
import { routeParams, type Region } from "@/i18n/routing";
import { storeClient } from "@/lib/api/client";
import { readCart, readPlaced } from "@/lib/api/cookies";
import { offlineMethod } from "@/lib/checkout/requirements";
import { getDeliveryMethods, toClientCart } from "@/lib/data/cart";
import { orNotFound } from "@/lib/data/catalog";

export const metadata = { title: "Checkout", robots: { index: false } };

export default async function Checkout({ params }: { params: Promise<Region & { id: string }> }) {
  const { base, country, locale, id } = await routeParams(params);
  const t = messagesFor(locale);
  const placed = (await readPlaced()).find((entry) => entry.cart_id === id);
  if (placed) redirect(`${base}/order-placed/${placed.id}`);
  const cookie = await readCart();
  if (!cookie || cookie.id !== id) notFound();

  const api = storeClient();
  const cart = toClientCart(await orNotFound(api.getCart(cookie)));
  if (cart.completed_at && cart.order_id) redirect(`${base}/order-placed/${cart.order_id}`);
  if (!cart.items.length) redirect(`${base}/cart`);
  const [deliveryMethods, payments] = await Promise.all([getDeliveryMethods(), api.listPaymentMethods(cookie)]);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href={`${base}/cart`} className="w-fit text-label text-muted underline">
          {t.checkout.back}
        </Link>
        <h1>{t.checkout.title}</h1>
      </div>
      <CheckoutForm initial={cart} deliveryMethods={deliveryMethods} paymentMethod={offlineMethod(payments.data)} country={country} />
    </div>
  );
}
