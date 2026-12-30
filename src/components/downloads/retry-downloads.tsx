"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui";
import { useStore } from "@/contexts/store";

export function RetryDownloads() {
  const d = useStore().t.downloads;
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button className="self-start" disabled={pending} onClick={() => start(() => router.refresh())}>
      {pending ? d.loadingList : d.retryList}
    </Button>
  );
}
