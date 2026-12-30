import { Banner, ButtonLink } from "@/components/ui";
import type { Messages } from "@/i18n";

export function SessionEnded({ base, t }: { base: string; t: Messages }) {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <Banner>{t.errors.invalid_token}</Banner>
      <ButtonLink href={`${base}/account`} variant="primary">
        {t.account.signIn}
      </ButtonLink>
    </div>
  );
}
