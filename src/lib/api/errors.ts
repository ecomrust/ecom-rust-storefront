import "server-only";
import { unstable_rethrow } from "next/navigation";
import { StoreApiError } from "@ecom/sdk";
import type { ActionError, ActionResult } from "@/types/action";
import { inAction } from "./session";

export function actionError(error: unknown): ActionError {
  unstable_rethrow(error);
  if (error instanceof StoreApiError) {
    return { code: error.code, message: error.message, fields: error.fields, details: error.details };
  }
  console.error("Storefront action failed", error instanceof Error ? error.name : "unknown");
  return { code: "internal_error", message: "Something went wrong", fields: {}, details: {} };
}

export const fail = (code: string, message = code, extra: Partial<ActionError> = {}): { ok: false; error: ActionError } => ({
  ok: false,
  error: { code, message, fields: {}, details: {}, ...extra },
});

export async function run<T>(work: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await inAction(work);
  } catch (error) {
    return { ok: false, error: actionError(error) };
  }
}
