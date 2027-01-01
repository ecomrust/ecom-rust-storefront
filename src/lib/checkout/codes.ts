/** Refusals the kernel gives before it stores a coupon change. */
const REFUSED = new Set([
  "coupon_code_not_found",
  "coupon_code_expired",
  "coupon_code_max_usage",
  "coupon_code_used",
  "coupon_code_better_exists",
  "rate_limit_exceeded",
  "cart_mismatch",
]);

/** Whether the kernel's cart may differ from the one shown after a failed coupon write. */
export const cartMayDiffer = (code: string) => !REFUSED.has(code);

export const normalizeCode = (code: string) => code.trim().toLowerCase();
