import { redirect } from "next/navigation";
import { AuthForm } from "@/components/account/auth-form";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { returnPath } from "@/lib/account";
import { getCustomer } from "@/lib/data/account";

export const metadata = { title: "Create account", robots: { index: false } };

export default async function Register({ params, searchParams }: {
  params: RegionParams;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { base, locale } = await routeParams(params);
  const next = returnPath((await searchParams).next, base);
  if (await getCustomer()) redirect(next ?? `${base}/account`);
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6">
      <h1>{messagesFor(locale).account.create}</h1>
      <AuthForm kind="register" next={next} />
    </div>
  );
}
