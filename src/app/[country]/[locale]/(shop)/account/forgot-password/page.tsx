import { AuthForm } from "@/components/account/auth-form";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";

export const metadata = { title: "Forgot password", robots: { index: false } };

export default async function ForgotPassword({ params }: { params: RegionParams }) {
  const { locale } = await routeParams(params);
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6">
      <h1>{messagesFor(locale).account.forgot}</h1>
      <AuthForm kind="forgot" />
    </div>
  );
}
