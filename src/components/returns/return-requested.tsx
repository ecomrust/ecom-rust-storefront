"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useStore } from "@/contexts/store";

/** Shows the success copy for this visit, then drops `returned` so a later load does not keep it. */
export function ReturnRequested() {
  const copy = useStore().t.returns;
  const pathname = usePathname();
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("returned")) return;
    url.searchParams.delete("returned");
    const next = `${pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, "", next);
  }, [pathname]);
  return <p role="status">{copy.requested}</p>;
}
