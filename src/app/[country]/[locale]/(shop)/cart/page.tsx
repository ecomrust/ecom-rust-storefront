import { CartPage } from "@/components/cart/cart-page";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { getCart } from "@/lib/data/cart";

export const metadata = { title: "Cart", robots: { index: false } };

export default async function Cart({ params }: { params: RegionParams }) {
  const { locale } = await routeParams(params);
  // Surfaces a failed cart read through the error boundary.
  await getCart();
  return (
    <div className="flex flex-col gap-6">
      <h1>{messagesFor(locale).cart.title}</h1>
      <CartPage />
    </div>
  );
}
