import Link from "next/link";
import { redirect, unstable_rethrow } from "next/navigation";
import type { List, StoreCreditBalance } from "@ecom/sdk";
import { AuthForm } from "@/components/account/auth-form";
import { AddressText, OrderList } from "@/components/account/orders";
import { AccountShell } from "@/components/account/shell";
import { Banner, ButtonLink, Card, EmptyState, Money } from "@/components/ui";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { isDefault, returnPath } from "@/lib/account";
import { accountRead, getCustomer } from "@/lib/data/account";
import { formatMoney, fromMinor, toMinor } from "@/lib/utils/money";

export const metadata = { title: "Account", robots: { index: false } };

export default async function Account({ params, searchParams }: {
  params: RegionParams;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { base, locale } = await routeParams(params);
  const t = messagesFor(locale);
  const a = t.account;
  const search = await searchParams;
  const next = returnPath(search.next, base);
  const customer = await getCustomer();
  if (!customer) {
    return (
      <div className="mx-auto flex max-w-md flex-col gap-6">
        <h1>{a.signIn}</h1>
        <AuthForm kind="signIn" next={next} />
      </div>
    );
  }
  if (next && next !== `${base}/account`) redirect(next);
  const [orders, addresses] = await accountRead(base, `${base}/account`, (api) =>
    Promise.all([api.listOrders({ limit: 1 }), api.listAddresses()]),
  );
  let credits: List<StoreCreditBalance> | undefined;
  try {
    credits = await accountRead(base, `${base}/account`, (api) => api.listStoreCredits({ limit: 100 }));
  } catch (error) {
    unstable_rethrow(error);
  }
  const preferred = addresses.data.find((x) => x.is_default_shipping) ?? addresses.data.find(isDefault);
  const creditByCurrency = new Map<string, bigint>();
  for (const row of credits?.data ?? []) creditByCurrency.set(row.currency, (creditByCurrency.get(row.currency) ?? 0n) + toMinor(row.amount_remaining));
  return (
    <AccountShell>
      <h1>{a.title}</h1>
      {search.reset === "1" && (
        <p role="status" className="rounded-md bg-success-surface p-4 text-success">
          {a.resetDone}
        </p>
      )}
      <Card className="flex flex-col gap-2">
        <h2>{a.profile}</h2>
        {customer.full_name && <p className="wrap-anywhere">{customer.full_name}</p>}
        <p className="wrap-anywhere text-muted">{customer.email}</p>
      </Card>
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>{a.recentOrder}</h2>
          <Link href={`${base}/account/orders`} className="inline-flex min-h-11 items-center underline">{a.viewOrders}</Link>
        </div>
        {orders.data.length ? (
          <OrderList orders={orders.data.slice(0, 1)} base={base} locale={locale} t={t} />
        ) : (
          <Card>
            <EmptyState copy={t.empty.recentOrders} action={<ButtonLink href={`${base}/products`}>{t.home.browse}</ButtonLink>} />
          </Card>
        )}
      </section>
      <Card className="flex flex-col gap-2">
        <h2>{a.defaultAddress}</h2>
        {preferred ? <AddressText address={preferred} /> : <p className="text-muted">{t.empty.addresses[1]}</p>}
        <Link href={`${base}/account/addresses`} className="inline-flex min-h-11 w-fit items-center underline">{a.manageAddresses}</Link>
      </Card>
      {!credits ? (
        <Card className="flex flex-col gap-2">
          <h2>{a.storeCreditBalance}</h2>
          <Banner>{a.storeCreditError}</Banner>
        </Card>
      ) : [...creditByCurrency].some(([, amount]) => amount > 0n) && (
        <Card className="flex flex-col gap-2">
          <h2>{a.storeCreditBalance}</h2>
          {[...creditByCurrency].filter(([, amount]) => amount > 0n).map(([currency, amount]) => (
            <p key={currency}>
              <Money>{formatMoney(fromMinor(amount), currency, locale)}</Money>
            </p>
          ))}
          <Link href={`${base}/account/gift-cards`} className="inline-flex min-h-11 w-fit items-center underline">{a.giftCards}</Link>
        </Card>
      )}
    </AccountShell>
  );
}
