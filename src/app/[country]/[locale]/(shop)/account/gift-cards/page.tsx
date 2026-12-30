import { unstable_rethrow } from "next/navigation";
import { AccountShell } from "@/components/account/shell";
import { Banner, Card, EmptyState, Money } from "@/components/ui";
import { messagesFor } from "@/i18n";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { accountRead } from "@/lib/data/account";
import { formatMoney } from "@/lib/utils/money";
import type { StoreClient } from "@ecom/sdk";

export const metadata = { title: "Gift cards and credit", robots: { index: false } };

async function readList<T>(base: string, path: string, read: (api: StoreClient) => Promise<T>): Promise<T | undefined> {
  try {
    return await accountRead(base, path, read);
  } catch (error) {
    unstable_rethrow(error);
    return undefined;
  }
}

export default async function GiftCards({ params }: { params: RegionParams }) {
  const { base, locale } = await routeParams(params);
  const t = messagesFor(locale);
  const a = t.account;
  const path = `${base}/account/gift-cards`;
  const [cards, credits] = await Promise.all([
    readList(base, path, (api) => api.listGiftCards({ limit: 100 })),
    readList(base, path, (api) => api.listStoreCredits({ limit: 100 })),
  ]);
  return (
    <AccountShell>
      <h1>{a.giftCards}</h1>
      <section className="flex flex-col gap-4">
        <h2>{a.giftCards}</h2>
        {!cards ? (
          <Banner>{a.giftCardsError}</Banner>
        ) : cards.data.length ? (
          <ul className="flex flex-col gap-4">
            {cards.data.map((card) => (
              <li key={card.id}>
                <Card className="flex flex-col gap-2">
                  <p className="font-semibold wrap-anywhere">{card.code}</p>
                  <p>
                    {a.remaining}: <Money>{formatMoney(card.amount_remaining, card.currency, locale)}</Money>
                  </p>
                  <p className="text-label text-muted">
                    {card.expires_at ? `${a.expires} ${card.expires_at.slice(0, 10)}` : a.noExpiry}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState copy={t.empty.giftCards} />
        )}
      </section>
      <section className="flex flex-col gap-4">
        <h2>{a.storeCreditBalance}</h2>
        {!credits ? (
          <Banner>{a.storeCreditError}</Banner>
        ) : credits.data.length ? (
          <ul className="flex flex-col gap-4">
            {credits.data.map((credit) => (
              <li key={credit.id}>
                <Card>
                  <p>
                    {a.remaining}: <Money>{formatMoney(credit.amount_remaining, credit.currency, locale)}</Money>
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState copy={t.empty.storeCredit} />
        )}
      </section>
    </AccountShell>
  );
}
