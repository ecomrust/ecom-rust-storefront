import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { StoreApiError, type Cart } from "@ecom/sdk";
import { b2bClient, b2bEnabled } from "@/lib/api/client";
import { readRefresh, readSession } from "@/lib/api/cookies";
import { getCart } from "@/lib/data/cart";

export type B2BAccess =
  | { kind: "off" }
  | { kind: "guest"; hidden: boolean; wall: boolean }
  | { kind: "pending" }
  | { kind: "member"; companyId?: string; hidden: boolean };

async function probe() {
  await connection();
  const api = b2bClient();
  try {
    const page = await api.listProducts({ customer: Boolean(await readRefresh()) });
    const hidden = page.data.length > 0 && page.data.every((row) => row.price == null);
    return { status: 200 as const, hidden, page };
  } catch (error) {
    if (error instanceof StoreApiError) return { status: error.status, code: error.code, hidden: false };
    throw error;
  }
}

export const resolveB2BAccess = cache(async (): Promise<B2BAccess> => {
  if (!b2bEnabled()) return { kind: "off" };
  const session = await readRefresh();
  const seen = await probe();
  if (!session) {
    if (seen.status === 401) return { kind: "guest", hidden: false, wall: true };
    return { kind: "guest", hidden: true, wall: false };
  }
  if (seen.status === 403 || seen.code === "trade_access_required") return { kind: "pending" };
  if (seen.status === 401) return { kind: "guest", hidden: false, wall: true };
  const cart = await getCart("b2b");
  const companyId = cart?.company_id ?? (await stampCompany());
  const priced = companyId ? await b2bClient().listProducts({ customer: true, companyId }) : seen.page;
  const hidden = Boolean(priced?.data.length && priced.data.every((row) => row.price == null));
  return { kind: "member", companyId, hidden };
});

async function stampCompany(): Promise<string | undefined> {
  if (!(await readRefresh())) return undefined;
  const api = b2bClient();
  try {
    const listed = await api.listCarts();
    const open = listed.data.find((cart) => !cart.completed_at && cart.company_id);
    if (open?.company_id) return open.company_id;
    const created = await api.createCart({}, undefined, true);
    const attached = await api.associateCart({ id: created.id, token: created.token }).catch(() => created);
    const companyId = attached.company_id ?? created.company_id ?? undefined;
    if (companyId) return companyId;
  } catch (error) {
    if (!(error instanceof StoreApiError && (error.status === 401 || error.status === 403))) throw error;
  }
  return undefined;
}

export const b2bCompanyId = async () => {
  const access = await resolveB2BAccess();
  return access.kind === "member" ? access.companyId : undefined;
};

export async function quoteBreaks(variantId: string, companyId?: string) {
  const api = b2bClient();
  const created = await api.createCart(companyId ? { company_id: companyId } : {}, undefined, true);
  const session = await readSession();
  const auth = { id: created.id, token: created.token, owner: session?.owner };
  await api.associateCart(auth).catch(() => undefined);
  const rows: { min_quantity: number; amount: string; currency: string }[] = [];
  let minimum = 1;
  let line: string | undefined;
  try {
    for (let quantity = 1; quantity <= 12; quantity++) {
      try {
        const cart: Cart = line
          ? await api.updateItem(auth, line, quantity)
          : await api.addItem(auth, variantId, quantity);
        line = cart.items[0]?.id;
        const price = cart.items[0]?.price;
        const currency = cart.currency;
        if (!price) continue;
        if (!rows.length) minimum = quantity;
        if (!rows.length || rows.at(-1)!.amount !== price) rows.push({ min_quantity: quantity, amount: price, currency });
      } catch (error) {
        if (error instanceof StoreApiError && error.code === "quantity_below_catalog_rule") continue;
        if (error instanceof StoreApiError && (error.code === "not_orderable" || error.status === 404)) break;
        throw error;
      }
    }
  } finally {
    // The throwaway cart is not the buyer's cart. Quantity 0 removes the line and releases the hold.
    if (line) await api.updateItem(auth, line, 0);
  }
  return { minimum, breaks: rows };
}
