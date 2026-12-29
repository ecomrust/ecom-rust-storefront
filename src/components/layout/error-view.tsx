"use client";

import { Button } from "@/components/ui";
import { useStore } from "@/contexts/store";

export default function ErrorView({ retry, message }: { error: unknown; retry: () => void; message?: string }) {
  const { t } = useStore();
  return (
    <section role="alert" className="flex flex-col items-center gap-4 py-16 text-center">
      <p className="max-w-md">{message ?? t.errors.generic}</p>
      <Button onClick={() => retry()}>{t.errors.retry}</Button>
    </section>
  );
}
