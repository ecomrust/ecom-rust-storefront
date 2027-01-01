import { en } from "./en";

export type Messages = typeof en;

const bundles: Record<string, Messages> = { en };

export const messagesFor = (locale: string): Messages => bundles[locale] ?? bundles[locale.split("-")[0]] ?? en;

export const errorCopy = (t: Messages, code: string) => t.errors[code] ?? t.errors.action;
