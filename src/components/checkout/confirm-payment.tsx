"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Banner, Button, ButtonLink, EmptyState, Skeleton } from "@/components/ui";
import { networkError } from "@/contexts/cart";
import { useStore } from "@/contexts/store";
import { confirmPayment } from "@/lib/actions/checkout";

const POLL_MS = 2000;
const POLL_LIMIT_MS = 30_000;

type View = "confirming" | "checking" | "pending" | "error" | "unknown" | "missing";

export function ConfirmingPayment() {
  const { t } = useStore();
  return (
    <div role="status" aria-label={t.payment.confirming} className="flex flex-col gap-4">
      <p className="text-label text-muted">{t.payment.confirming}</p>
      <Skeleton className="h-32" />
    </div>
  );
}

export function ConfirmPayment({ cartId, sessionId, clientData }: {
  cartId: string;
  sessionId?: string;
  clientData: Record<string, string>;
}) {
  const { base, t } = useStore();
  const router = useRouter();
  const [view, setView] = useState<View>(sessionId ? "confirming" : "missing");
  const [last, setLast] = useState<"pending" | "error">("pending");
  const started = useRef(false);
  const alive = useRef(true);
  const running = useRef(false);

  async function check(retryKey?: string) {
    if (!sessionId || running.current) return;
    running.current = true;
    try {
      await poll(sessionId, retryKey);
    } finally {
      running.current = false;
    }
  }

  async function poll(sessionId: string, retryKey?: string) {
    const deadline = Date.now() + POLL_LIMIT_MS;
    for (;;) {
      const result = await confirmPayment({ cartId, sessionId, clientData, retryKey }).catch(() => ({ ok: false as const, error: networkError }));
      if (!alive.current) return;
      if (!result.ok) {
        if (result.error.code === "provider_outcome_unknown") return setView("unknown");
        setLast("error");
        return setView("error");
      }
      const outcome = result.data;
      if (outcome.state === "placed") return router.replace(`${base}/order-placed/${outcome.orderId}`);
      if (outcome.state === "failed") return router.replace(`${base}/checkout/${cartId}?payment_error=${encodeURIComponent(outcome.code)}`);
      if (outcome.state !== "processing") return setView(outcome.state);
      if (Date.now() + POLL_MS > deadline) {
        setLast("pending");
        return setView("pending");
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      if (!alive.current) return;
    }
  }

  useEffect(() => {
    alive.current = true;
    if (!started.current) {
      started.current = true;
      void check();
    }
    return () => {
      alive.current = false;
    };
  }, []);

  const shown = view === "checking" ? last : view;
  return (
    <div className="mx-auto flex max-w-checkout flex-col gap-6">
      <h1>{t.payment.title}</h1>
      {shown === "confirming" && <ConfirmingPayment />}
      {shown === "missing" && (
        <EmptyState copy={t.empty.confirmPayment} action={<ButtonLink href={`${base}/checkout/${cartId}`}>{t.payment.back}</ButtonLink>} />
      )}
      {shown === "unknown" && <Banner>{t.errors.provider_outcome_unknown}</Banner>}
      {(shown === "pending" || shown === "error") && (
        <>
          {shown === "pending" ? <p role="status">{t.payment.pending}</p> : <Banner>{t.payment.error}</Banner>}
          <Button
            variant="primary"
            className="self-start aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            aria-disabled={view === "checking"}
            onClick={() => {
              if (running.current) return;
              setView("checking");
              void check(crypto.randomUUID());
            }}
          >
            {view === "checking" ? t.payment.checking : t.payment.check}
          </Button>
        </>
      )}
    </div>
  );
}
