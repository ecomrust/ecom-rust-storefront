import { CartPage } from "@/components/cart/cart-page";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { resolveB2BAccess } from "@/lib/b2b/access";
import { getCart } from "@/lib/data/cart";
import { redirect } from "next/navigation";

export const metadata = { title: "Trade cart", robots: { index: false } };

export default async function B2BCart({ params }: { params: RegionParams }) {
  const { base, locale } = await routeParams(params);
  const access = await resolveB2BAccess();
  if (access.kind !== "member") redirect(`${base}/b2b/sign-in`);
  const cart = await getCart("b2b");
  return (
    <div className="flex flex-col gap-6">
      <h1>{messagesFor(locale).cart.title}</h1>
      {cart?.company_id && <p data-testid="company-stamp">{cart.company_id}</p>}
      <CartPage initial={cart} />
    </div>
  );
}
