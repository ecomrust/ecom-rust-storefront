import Link from "next/link";
import { Main, SkipLink } from "@/components/layout/shell";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { storeName } from "@/lib/data/catalog";

export default async function CheckoutLayout({ children, params }: { children: React.ReactNode; params: RegionParams }) {
  const { base, locale } = await routeParams(params);
  const t = messagesFor(locale);
  return (
    <>
      <SkipLink label={t.skip} />
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-content items-center px-4 py-2">
          <Link href={base} className="flex min-h-11 min-w-0 items-center text-heading font-semibold">
            <span className="truncate">{(await storeName()) ?? t.storefront}</span>
          </Link>
        </div>
      </header>
      <Main>{children}</Main>
    </>
  );
}
