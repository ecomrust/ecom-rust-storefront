import { notFound, redirect } from "next/navigation";
import { ConfirmPayment } from "@/components/checkout/confirm-payment";
import { SessionEnded } from "@/components/checkout/session-ended";
import { messagesFor } from "@/i18n";
import { routeParams, type Region } from "@/i18n/routing";
import { readPayment, readPlaced, sessionEndedFor } from "@/lib/api/cookies";
import { cartSurface, checkoutCart, heldCart } from "@/lib/data/cart";
import { isUuid } from "@/lib/utils/ids";

export const metadata = { title: "Confirming payment", robots: { index: false }, referrer: "no-referrer" };

export default async function ConfirmPaymentPage({ params, searchParams }: {
  params: Promise<Region & { id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { base, locale, id } = await routeParams(params);
  if (!isUuid(id)) notFound();
  const placed = (await readPlaced()).find((entry) => entry.cart_id === id);
  if (placed) redirect(`${base}/order-placed/${placed.id}`);
  const cookie = await heldCart(id);
  if (!cookie && (await sessionEndedFor(id))) return <SessionEnded base={base} t={messagesFor(locale)} />;
  if (!cookie || cookie.id !== id) notFound();
  const cart = await checkoutCart(cookie, await cartSurface(id));
  if (!cart) return <SessionEnded base={base} t={messagesFor(locale)} />;
  if (cart.completed_at && cart.order_id) redirect(`${base}/order-placed/${cart.order_id}`);

  const { session, ...rest } = await searchParams;
  const stored = await readPayment(await cartSurface(id));
  const sessionId = isUuid(session) ? session : stored?.cart_id === id ? stored.session_id : undefined;
  const clientData = Object.fromEntries(
    Object.entries(rest)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[0].length <= 100 && entry[1].length <= 2048)
      .slice(0, 20),
  );
  return <ConfirmPayment cartId={id} sessionId={isUuid(sessionId) ? sessionId : undefined} clientData={clientData} />;
}
