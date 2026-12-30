"use client";

import { DownloadError } from "@/components/downloads/route-state";

export default function Error(props: { error: unknown; retry: () => void }) {
  return <DownloadError {...props} />;
}
