import { CartDrawer } from "@/components/cart/cart-drawer";
import { Header } from "@/components/layout/header";
import { Main, SkipLink } from "@/components/layout/shell";
import { CartProvider } from "@/contexts/cart";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { readRefresh } from "@/lib/api/cookies";
import { getCart } from "@/lib/data/cart";
import { b2bEnabled, listCategories, storeName } from "@/lib/data/catalog";

export default async function ShopLayout({ children, params }: { children: React.ReactNode; params: RegionParams }) {
  const { locale } = await routeParams(params);
  const t = messagesFor(locale);
  const [name, categories, cart, session] = await Promise.all([storeName(), listCategories(), getCart().catch(() => null), readRefresh()]);
  return (
    <CartProvider initial={cart}>
      <SkipLink label={t.skip} />
      <Header name={name ?? t.storefront} categories={categories.filter((c) => !c.parent_id)} signedIn={Boolean(session)} b2b={b2bEnabled()} />
      <Main>{children}</Main>
      <footer className="border-t border-border bg-surface">
        <p className="mx-auto max-w-content px-4 py-6 text-label text-muted">{name ?? t.storefront}</p>
      </footer>
      <CartDrawer />
    </CartProvider>
  );
}
