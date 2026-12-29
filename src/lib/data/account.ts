import "server-only";
import { cache } from "react";
import { StoreApiError, type Customer } from "@ecom/sdk";
import { storeClient } from "@/lib/api/client";
import { readRefresh } from "@/lib/api/cookies";

export const signedOut = (error: unknown) => error instanceof StoreApiError && error.status === 401;

/** The signed-in customer, or undefined for a guest or an ended session. */
export const getCustomer = cache(async (): Promise<Customer | undefined> => {
  if (!(await readRefresh())) return undefined;
  try {
    return await storeClient().getCustomer();
  } catch (error) {
    if (signedOut(error)) return undefined;
    throw error;
  }
});
