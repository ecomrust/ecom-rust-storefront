import { notFound, redirect } from "next/navigation";
import { ConfirmPayment } from "@/components/checkout/confirm-payment";
import { routeParams, type Region } from "@/i18n/routing";
import { storeClient } from "@/lib/api/client";
import { readCart, readPayment, readPlaced } from "@/lib/api/cookies";
import { orNotFound } from "@/lib/data/catalog";
import { isUuid } from "@/lib/utils/ids";

export const metadata = { title: "Confirming payment", robots: { index: false }, referrer: "no-referrer" };

export default async function ConfirmPaymentPage({ params, searchParams }: {
  params: Promise<Region & { id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { base, id } = await routeParams(params);
  if (!isUuid(id)) notFound();
  const placed = (await readPlaced()).find((entry) => entry.cart_id === id);
  if (placed) redirect(`${base}/order-placed/${placed.id}`);
  const cookie = await readCart();
  if (!cookie || cookie.id !== id) notFound();
  const cart = await orNotFound(storeClient().getCart(cookie));
  if (cart.completed_at && cart.order_id) redirect(`${base}/order-placed/${cart.order_id}`);

  const { session, ...rest } = await searchParams;
  const stored = await readPayment();
  const sessionId = session === undefined ? (stored?.cart_id === id ? stored.session_id : undefined) : session;
  const clientData = Object.fromEntries(
    Object.entries(rest)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[0].length <= 100 && entry[1].length <= 2048)
      .slice(0, 20),
  );
  return <ConfirmPayment cartId={id} sessionId={isUuid(sessionId) ? sessionId : undefined} clientData={clientData} />;
}
