"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { Category } from "@ecom/sdk/types";
import { Icon } from "@/components/ui";
import { Dialog } from "@/components/ui/dialog";
import { useCart } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { categoryPath } from "@/lib/utils/paths";

export function Header({ name, categories, signedIn, b2b }: { name: string; categories: Category[]; signedIn: boolean; b2b?: boolean }) {
  const { base, t } = useStore();
  const { cart, setDrawerOpen } = useCart();
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const count = cart?.total_quantity ?? 0;
  const links = [
    { href: base, label: t.nav.home },
    { href: `${base}/products`, label: t.nav.products },
    ...categories.map((c) => ({ href: `${base}${categoryPath(c.permalink)}`, label: c.name })),
    ...(b2b ? [{ href: `${base}/b2b`, label: t.nav.b2b }] : []),
  ];
  const account = { href: `${base}/account`, label: signedIn ? t.nav.account : t.nav.signIn };
  const nav = (items: typeof links, onClick?: () => void) =>
    items.map(({ href, label }) => {
      const active = href === base ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
      return (
        <Link
          key={href}
          href={href}
          onClick={onClick}
          aria-current={active ? "page" : undefined}
          className={`flex min-h-11 max-w-60 items-center border-b-2 px-2 ${active ? "border-accent font-semibold" : "border-transparent"}`}
        >
          <span className="truncate">{label}</span>
        </Link>
      );
    });

  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex max-w-content items-center gap-2 px-4 py-2 md:gap-6">
        <button type="button" aria-label={t.nav.menu} onClick={() => setMenu(true)} className="flex size-11 shrink-0 cursor-pointer items-center justify-center md:hidden">
          <Icon name="menu" />
        </button>
        <Link href={base} className="min-w-0 truncate text-heading font-semibold">
          {name}
        </Link>
        <nav aria-label={t.nav.label} className="hidden min-w-0 flex-1 flex-wrap md:flex">
          {nav(links)}
        </nav>
        <div className="hidden shrink-0 md:block">{nav([account])}</div>
        <Link
          href={`${base}/cart`}
          aria-label={count ? `${t.nav.openCart}, ${t.cart.items(count)}` : t.nav.openCart}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey) return;
            event.preventDefault();
            setDrawerOpen(true);
          }}
          className="ml-auto flex min-h-11 md:ml-0 min-w-11 shrink-0 items-center justify-center gap-1 rounded-md px-2 hover:bg-background"
        >
          <Icon name="cart" />
          {count > 0 && (
            <span data-testid="cart-count" className="rounded bg-foreground px-2 py-1 text-label font-semibold text-white tabular-nums">
              {count}
            </span>
          )}
        </Link>
      </div>
      <Dialog open={menu} onClose={() => setMenu(false)} title={name} closeLabel={t.nav.closeMenu} drawer="left">
        <nav aria-label={t.nav.label} className="flex flex-col">
          {nav([...links, account], () => setMenu(false))}
        </nav>
      </Dialog>
    </header>
  );
}
