import { AuthForm } from "@/components/account/auth-form";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { getCustomer } from "@/lib/data/account";
import { redirect } from "next/navigation";

export const metadata = { title: "Trade sign in", robots: { index: false } };

export default async function B2BSignIn({ params }: { params: RegionParams }) {
  const { base, locale } = await routeParams(params);
  if (await getCustomer()) redirect(`${base}/b2b`);
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6">
      <h1>{messagesFor(locale).b2b.signIn}</h1>
      <AuthForm kind="signIn" next={`${base}/b2b`} />
    </div>
  );
}
