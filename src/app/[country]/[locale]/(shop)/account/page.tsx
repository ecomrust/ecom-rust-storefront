import { redirect } from "next/navigation";
import { AuthForm } from "@/components/account/auth-form";
import { AccountShell } from "@/components/account/shell";
import { Card } from "@/components/ui";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { returnPath } from "@/lib/account";
import { getCustomer } from "@/lib/data/account";

export const metadata = { title: "Account", robots: { index: false } };

export default async function Account({ params, searchParams }: {
  params: RegionParams;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { base, locale } = await routeParams(params);
  const a = messagesFor(locale).account;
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
    </AccountShell>
  );
}
