"use client";

import ErrorView from "@/components/layout/error-view";
import { useStore } from "@/contexts/store";

export default function ConfirmPaymentError(props: { error: unknown; retry: () => void }) {
  const { t } = useStore();
  return <ErrorView {...props} message={t.payment.error} />;
}
