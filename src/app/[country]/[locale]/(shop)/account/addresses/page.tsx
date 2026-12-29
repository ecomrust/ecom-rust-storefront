import { AddressBook } from "@/components/account/address-book";
import { AccountShell } from "@/components/account/shell";
import { routeParams, type RegionParams } from "@/i18n/routing";
import { accountRead } from "@/lib/data/account";

export const metadata = { title: "Addresses", robots: { index: false } };

export default async function Addresses({ params }: { params: RegionParams }) {
  const { base, country } = await routeParams(params);
  const { data } = await accountRead(base, `${base}/account/addresses`, (api) => api.listAddresses());
  return (
    <AccountShell>
      <AddressBook addresses={data} country={country} />
    </AccountShell>
  );
}
