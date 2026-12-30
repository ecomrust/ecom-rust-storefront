"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { useStore } from "@/contexts/store";
import { downloadHref } from "@/lib/downloads";

export function DownloadButton({ token, label, primary }: { token: string; label?: string; primary?: boolean }) {
  const d = useStore().t.downloads;
  const [starting, setStarting] = useState(false);
  // An attachment leaves this page open, so the button comes back after the download starts.
  useEffect(() => {
    if (!starting) return;
    const timer = setTimeout(() => setStarting(false), 3000);
    return () => clearTimeout(timer);
  }, [starting]);
  return (
    <Button
      variant={primary ? "primary" : "outline"}
      className={primary ? "self-start" : undefined}
      disabled={starting}
      aria-busy={starting || undefined}
      aria-label={label && !starting ? `${d.download}: ${label}` : undefined}
      onClick={() => {
        if (starting) return;
        setStarting(true);
        window.location.assign(downloadHref(token));
      }}
    >
      {starting ? d.starting : d.download}
    </Button>
  );
}
