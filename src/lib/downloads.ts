import type { DigitalLink } from "@ecom/sdk/types";

/** The kernel's download token: a link id and its signature. */
export const isDownloadToken = (token: string) => /^[0-9a-f]{32}\.[0-9a-f]{64}$/.test(token);

export const downloadHref = (token: string) => `/api/downloads/${encodeURIComponent(token)}`;

/** Links of paid orders. A link refused for any reason but expiry or its limit waits for payment. */
export const issuedDownloads = (links: DigitalLink[], orderId?: string) =>
  links.filter((l) => (!orderId || l.order_id === orderId) && (l.authorizable || l.expired || l.access_limit_exceeded));
