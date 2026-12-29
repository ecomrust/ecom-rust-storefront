"use client";

import { AccountError } from "@/components/account/route-state";

export default function Error(props: { error: unknown; retry: () => void }) {
  return <AccountError {...props} copy="addressesError" />;
}
