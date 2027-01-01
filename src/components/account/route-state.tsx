"use client";

import ErrorView from "@/components/layout/error-view";
import { Skeleton } from "@/components/ui";
import { useStore } from "@/contexts/store";
import type { Messages } from "@/i18n";

export type AccountCopy = { [K in keyof Messages["account"]]: Messages["account"][K] extends string ? K : never }[keyof Messages["account"]];

export function AccountLoading({ copy, narrow }: { copy: AccountCopy; narrow?: boolean }) {
  const label = useStore().t.account[copy];
  return (
    <div role="status" aria-label={label} className={`flex flex-col gap-4 ${narrow ? "mx-auto max-w-md" : ""}`}>
      <p className="text-label text-muted">{label}</p>
      <Skeleton className="h-9 w-48" />
      <Skeleton className="h-48" />
    </div>
  );
}

export function AccountError({ copy, ...props }: { copy: AccountCopy; error: unknown; retry: () => void }) {
  return <ErrorView {...props} message={useStore().t.account[copy]} />;
}
