"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Banner, Button } from "@/components/ui";
import { networkError } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { errorCopy } from "@/i18n";
import { signOut } from "@/lib/actions/account";

export function AccountShell({ children }: { children: ReactNode }) {
  const { base, t } = useStore();
  const a = t.account;
  const pathname = usePathname();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const home = `${base}/account`;
  const links = [[home, a.overview], [`${home}/orders`, a.orders], [`${home}/addresses`, a.addresses], [`${home}/gift-cards`, a.giftCards]];

  async function leave() {
    setLeaving(true);
    setError(null);
    const result = await signOut().catch(() => ({ ok: false as const, error: networkError }));
    if (result.ok) return router.replace(result.data);
    setLeaving(false);
    setError(result.error.code);
  }

  return (
    <div className="grid items-start gap-6 md:grid-cols-[240px_minmax(0,1fr)] md:gap-8">
      <nav aria-label={a.nav} className="flex flex-wrap items-center gap-2 md:flex-col md:items-stretch">
        {links.map(([href, label]) => {
          const active = href === home ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 items-center border-b-2 px-2 ${active ? "border-accent font-semibold" : "border-transparent"}`}
            >
              {label}
            </Link>
          );
        })}
        <Button onClick={leave} disabled={leaving}>
          {leaving ? a.signingOut : a.signOut}
        </Button>
        {error && <Banner>{errorCopy(t, error)}</Banner>}
      </nav>
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
    </div>
  );
}
