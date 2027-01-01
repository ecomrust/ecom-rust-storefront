import { notFound } from "next/navigation";
import Link from "next/link";
import { CartDrawer } from "@/components/cart/cart-drawer";
import { Main, SkipLink } from "@/components/layout/shell";
import { CartProvider } from "@/contexts/cart";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { readRefresh } from "@/lib/api/cookies";
import { resolveB2BAccess } from "@/lib/b2b/access";
import { getCart } from "@/lib/data/cart";
import { b2bEnabled, storeName } from "@/lib/data/catalog";

export const metadata = { robots: { index: false, follow: false } };

export default async function B2BLayout({ children, params }: { children: React.ReactNode; params: RegionParams }) {
  if (!b2bEnabled()) notFound();
  const { base, locale } = await routeParams(params);
  const t = messagesFor(locale);
  const access = await resolveB2BAccess();
  if (access.kind === "off") notFound();
  const cart = access.kind === "member" ? await getCart("b2b").catch(() => null) : null;
  const name = (await storeName()) ?? t.storefront;
  return (
    <CartProvider initial={cart} surface="b2b">
      <SkipLink label={t.skip} />
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-content flex-wrap items-center gap-4 px-4 py-2">
          <Link href={`${base}/b2b`} className="min-h-11 truncate text-heading font-semibold">
            {name} {t.b2b.title}
          </Link>
          <nav aria-label={t.nav.label} className="flex flex-wrap gap-2">
            <Link href={`${base}/b2b`} className="inline-flex min-h-11 items-center px-2">
              {t.nav.products}
            </Link>
            <Link href={`${base}/b2b/cart`} className="inline-flex min-h-11 items-center px-2">
              {t.cart.title}
            </Link>
            <Link href={`${base}/b2b/orders`} className="inline-flex min-h-11 items-center px-2">
              {t.b2b.orders}
            </Link>
            <Link href={`${base}/b2b/sign-in`} className="inline-flex min-h-11 items-center px-2">
              {(await readRefresh()) ? t.nav.account : t.nav.signIn}
            </Link>
            <Link href={base} className="inline-flex min-h-11 items-center px-2">
              {t.nav.home}
            </Link>
          </nav>
        </div>
      </header>
      <Main>{children}</Main>
      <CartDrawer />
    </CartProvider>
  );
}
