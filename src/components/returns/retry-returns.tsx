"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui";
import { useStore } from "@/contexts/store";

export function RetryReturns() {
  const copy = useStore().t.returns;
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button className="self-start" disabled={pending} onClick={() => start(() => router.refresh())}>
      {pending ? copy.loadingList : copy.retryList}
    </Button>
  );
}
