import { Suspense } from "react";
import { StoreApiError, type DigitalLink } from "@ecom/sdk";
import { Badge, Banner, Card, Skeleton } from "@/components/ui";
import type { Messages } from "@/i18n";
import { storeClient } from "@/lib/api/client";
import { issuedDownloads } from "@/lib/downloads";
import { DownloadButton } from "./download-button";
import { RetryDownloads } from "./retry-downloads";

interface Props {
  locale: string;
  t: Messages;
  /** Lists only this order's downloads, and shows the empty copy when it has none. */
  orderId?: string;
}

/** The customer's downloads, loaded apart from the rest of the page. */
export function DownloadList(props: Props) {
  const label = props.t.downloads.loadingList;
  return (
    <Suspense
      fallback={
        <div role="status" aria-label={label} className="flex flex-col gap-2">
          <p className="text-label text-muted">{label}</p>
          <Skeleton className="h-24" />
        </div>
      }
    >
      <Downloads {...props} />
    </Suspense>
  );
}

async function Downloads({ locale, t, orderId }: Props) {
  const d = t.downloads;
  let links: DigitalLink[];
  try {
    links = issuedDownloads((await storeClient().listDigitalLinks()).data, orderId);
  } catch (error) {
    if (!(error instanceof StoreApiError)) throw error;
    return (
      <Card className="flex flex-col gap-4">
        <h2>{d.title}</h2>
        <Banner>{d.listError}</Banner>
        <RetryDownloads />
      </Card>
    );
  }
  if (!links.length && !orderId) return null;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  return (
    <Card className="flex flex-col gap-4">
      <h2>{d.title}</h2>
      {links.length ? (
        <ul className="flex flex-col divide-y divide-border">
          {links.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
              <div className="flex min-w-0 flex-col gap-1">
                <p className="font-semibold wrap-anywhere">{l.filename}</p>
                <p className="text-label text-muted tabular-nums">{d.used(l.access_counter, l.authorized_clicks)}</p>
                <p className="text-label text-muted">
                  {l.expires_at ? <time dateTime={l.expires_at}>{d.expires(date.format(new Date(l.expires_at)))}</time> : d.noExpiry}
                </p>
              </div>
              {l.authorizable ? (
                <DownloadButton token={l.token} label={l.filename} />
              ) : (
                <Badge>{l.expired ? d.expired : d.exhausted}</Badge>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="font-semibold">{t.empty.downloads[0]}</p>
          <p className="text-muted">{t.empty.downloads[1]}</p>
        </div>
      )}
    </Card>
  );
}
