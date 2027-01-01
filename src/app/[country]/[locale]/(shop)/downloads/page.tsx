import { EmptyState } from "@/components/ui";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";

export const metadata = { title: "Download", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function IncompleteDownload({ params }: { params: RegionParams }) {
  const { locale } = await routeParams(params);
  return <EmptyState copy={messagesFor(locale).empty.download} />;
}
