import { OrderList } from "@/components/account/orders";
import { AccountShell } from "@/components/account/shell";
import { DownloadList } from "@/components/downloads/download-list";
import { ButtonLink, EmptyState } from "@/components/ui";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { accountRead } from "@/lib/data/account";
import { listingHref, parseListingParams } from "@/lib/utils/listing";

export const metadata = { title: "Orders", robots: { index: false } };

export default async function Orders({ params, searchParams }: {
  params: RegionParams;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { base, locale } = await routeParams(params);
  const t = messagesFor(locale);
  const { cursor } = parseListingParams(await searchParams);
  const path = `${base}/account/orders`;
  const page = await accountRead(base, listingHref(path, { cursor }), (api) => api.listOrders({ cursor, limit: 20 }));
  const next = page.meta.next_cursor;
  return (
    <AccountShell>
      <h1>{t.account.orders}</h1>
      {page.data.length ? (
        <OrderList orders={page.data} base={base} locale={locale} t={t} />
      ) : (
        <EmptyState copy={t.empty.orders} action={<ButtonLink href={`${base}/products`}>{t.home.browse}</ButtonLink>} />
      )}
      {(next || cursor) && (
        <div className="flex flex-wrap gap-2">
          {cursor && <ButtonLink href={path}>{t.listing.first}</ButtonLink>}
          {next && <ButtonLink href={listingHref(path, { cursor: next })}>{t.listing.next}</ButtonLink>}
        </div>
      )}
      {(page.data.length > 0 || cursor) && <DownloadList locale={locale} t={t} />}
    </AccountShell>
  );
}
