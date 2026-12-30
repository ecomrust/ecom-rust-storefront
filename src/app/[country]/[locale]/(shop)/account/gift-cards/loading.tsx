import { AccountLoading } from "@/components/account/route-state";

export default function Loading() {
  return (
    <div className="flex flex-col gap-6">
      <AccountLoading copy="loadingGiftCards" />
      <AccountLoading copy="loadingStoreCredit" />
    </div>
  );
}
