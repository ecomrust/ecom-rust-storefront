"use client";

import { createContext, useContext, type ReactNode } from "react";
import { messagesFor } from "@/i18n";

const StoreContext = createContext({ base: "", locale: "en" });

export function StoreProvider({ base, locale, children }: { base: string; locale: string; children: ReactNode }) {
  return <StoreContext value={{ base, locale }}>{children}</StoreContext>;
}

export function useStore() {
  const { base, locale } = useContext(StoreContext);
  return { base, locale, t: messagesFor(locale) };
}
