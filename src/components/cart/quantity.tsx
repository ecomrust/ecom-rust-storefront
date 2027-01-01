"use client";

import { Icon } from "@/components/ui";
import { useStore } from "@/contexts/store";

export function QuantityPicker({
  value,
  onChange,
  disabled,
  label,
  max = 999,
  min = 1,
}: {
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  label?: string;
  max?: number;
  min?: number;
}) {
  const { t } = useStore();
  const step = "flex size-11 cursor-pointer items-center justify-center disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div role="group" aria-label={label ?? t.product.quantity} className="inline-flex w-fit items-center rounded-md border border-border bg-surface">
      <button type="button" className={step} aria-label={t.product.decrease} disabled={disabled || value <= min} onClick={() => onChange(value - 1)}>
        <Icon name="minus" />
      </button>
      <output aria-live="polite" className="min-w-8 text-center tabular-nums">
        {value}
      </output>
      <button type="button" className={step} aria-label={t.product.increase} disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
