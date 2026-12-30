import { AuthForm } from "@/components/account/auth-form";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";

export const metadata = { title: "Reset password", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function ResetPassword({ params, searchParams }: {
  params: RegionParams;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await routeParams(params);
  const { token } = await searchParams;
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6">
      <h1>{messagesFor(locale).account.reset}</h1>
      <AuthForm kind="reset" token={typeof token === "string" && token.length <= 256 ? token : undefined} />
    </div>
  );
}
