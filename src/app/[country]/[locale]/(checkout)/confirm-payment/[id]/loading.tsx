import { ConfirmingPayment } from "@/components/checkout/confirm-payment";

export default function Loading() {
  return (
    <div className="mx-auto flex max-w-checkout flex-col gap-6">
      <ConfirmingPayment />
    </div>
  );
}
