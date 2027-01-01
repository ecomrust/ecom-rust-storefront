"use client";

import ErrorView from "@/components/layout/error-view";
import { Skeleton } from "@/components/ui";
import { useStore } from "@/contexts/store";

export function DownloadLoading() {
  const label = useStore().t.downloads.loading;
  return (
    <div role="status" aria-label={label} className="mx-auto flex max-w-md flex-col gap-4">
      <p className="text-label text-muted">{label}</p>
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-32" />
    </div>
  );
}

export function DownloadError(props: { error: unknown; retry: () => void }) {
  return <ErrorView {...props} message={useStore().t.downloads.error} />;
}
