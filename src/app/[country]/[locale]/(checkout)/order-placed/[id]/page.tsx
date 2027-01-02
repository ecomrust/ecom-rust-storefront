import { notFound, redirect } from "next/navigation";
import { OrderPlaced } from "@/components/order/order-placed";
import { routeParams, type Region } from "@/i18n/routing";
import { clientFor } from "@/lib/api/client";
import { readPlaced } from "@/lib/api/cookies";
import { purchaseOrNotFound, purchaseToken, withoutDownloads } from "@/lib/data/cart";
import { isUuid } from "@/lib/utils/ids";

export const metadata = { title: "Order placed", robots: { index: false } };

export default async function OrderPlacedPage({ params }: { params: Promise<Region & { id: string }> }) {
  const { base, id } = await routeParams(params);
  if (!isUuid(id)) notFound();
  const byCart = (await readPlaced()).find((entry) => entry.cart_id === id);
  if (byCart) redirect(`${base}/order-placed/${byCart.id}`);
  const purchase = await purchaseToken(id);
  if (!purchase) notFound();
  const order = await purchaseOrNotFound(clientFor(purchase.surface).getOrder(id, purchase.token, purchase.owner));
  return <OrderPlaced initial={withoutDownloads(order)} continueHref={purchase.surface === "b2b" ? `${base}/b2b` : `${base}/products`} productBase={purchase.surface === "b2b" ? `${base}/b2b/products` : undefined} />;
}
