import { StoreApiError } from "@ecom/sdk";
import { DownloadButton } from "@/components/downloads/download-button";
import { Banner, Card, EmptyState } from "@/components/ui";
import { messagesFor } from "@/i18n";
import { routeParams, type Region } from "@/i18n/routing";
import { storeClient } from "@/lib/api/client";
import { isDownloadToken } from "@/lib/downloads";

export const metadata = { title: "Download", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function Download({ params }: { params: Promise<Region & { token: string }> }) {
  const { locale, token } = await routeParams(params);
  const t = messagesFor(locale);
  if (!isDownloadToken(token)) return <EmptyState copy={t.empty.download} />;
  const available = await storeClient().checkDigitalLink(token).then(
    () => true,
    (error) => {
      if (error instanceof StoreApiError && error.code === "digital_link_unavailable") return false;
      throw error;
    },
  );
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6">
      <h1>{t.downloads.landing}</h1>
      {available ? (
        <Card className="flex flex-col gap-4">
          <p>{t.downloads.ready}</p>
          <DownloadButton token={token} primary />
        </Card>
      ) : (
        <Banner>{t.errors.digital_link_unavailable}</Banner>
      )}
    </div>
  );
}
