"use client";

import ErrorView from "@/components/layout/error-view";
import { useStore } from "@/contexts/store";

export default function Error(props: { error: unknown; retry: () => void }) {
  const a = useStore().t.account;
  return <ErrorView {...props} message={`${a.giftCardsError} ${a.storeCreditError}`} />;
}
