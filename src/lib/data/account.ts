import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { StoreApiError, type Customer, type StoreClient } from "@ecom/sdk";
import { signInHref } from "@/lib/account";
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

/** Reads account data, sending a guest or an ended session to sign in and come back to `path`. */
export async function accountRead<T>(base: string, path: string, read: (api: StoreClient) => Promise<T>): Promise<T> {
  const signIn = () => redirect(signInHref(base, path));
  if (!(await readRefresh())) return signIn();
  try {
    return await read(storeClient());
  } catch (error) {
    if (signedOut(error)) return signIn();
    throw error;
  }
}
