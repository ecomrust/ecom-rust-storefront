import { OrderList } from "@/components/account/orders";
import { EmptyState } from "@/components/ui";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { b2bClient } from "@/lib/api/client";
import { resolveB2BAccess } from "@/lib/b2b/access";
import { redirect } from "next/navigation";

export const metadata = { title: "Company orders", robots: { index: false } };

export default async function B2BOrders({ params }: { params: RegionParams }) {
  const { base, locale } = await routeParams(params);
  const t = messagesFor(locale);
  const access = await resolveB2BAccess();
  if (access.kind !== "member") redirect(`${base}/b2b/sign-in`);
  const page = await b2bClient().listOrders({ limit: 20 });
  return (
    <div className="flex flex-col gap-6">
      <h1>{t.b2b.orders}</h1>
      {page.data.length ? <OrderList orders={page.data} base={base} locale={locale} t={t} /> : <EmptyState copy={t.empty.orders} />}
    </div>
  );
}
