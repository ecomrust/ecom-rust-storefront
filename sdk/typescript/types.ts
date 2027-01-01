/** A decimal amount on the wire, such as "25.00". */
export type Decimal = string;

export interface Money {
  amount: Decimal;
  currency: string;
}

export interface List<T> {
  data: T[];
  meta: { next_cursor: string | null; has_more: boolean; total_count?: number };
}

export interface Store {
  id: string;
  name: string;
  default_currency: string;
  default_locale: string;
  default_country_code: string;
  tax_inclusive: boolean;
  server_side_key: boolean;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  purchasable: boolean;
  in_stock: boolean;
  digital?: boolean;
  default_variant_id: string | null;
  price: Money | null;
  thumbnail_url: string | null;
}

export interface Variant {
  id: string;
  sku: string | null;
  price: Money | null;
  options_text: string;
  option_value_ids: string[];
  in_stock: boolean;
  purchasable: boolean;
}

export interface OptionType {
  id: string;
  name: string;
  label: string;
  values: { id: string; name: string; label: string }[];
}

export interface Media {
  id: string;
  alt: string | null;
  position: number;
  original_url: string;
}

export interface ProductDetail extends Product {
  variants: Variant[];
  option_types: OptionType[];
  media: Media[];
}

export interface ProductFilters {
  filters: { type: string; min?: Money; max?: Money }[];
  sort_options: string[];
  default_sort: string;
  total_count?: number;
}

export interface Category {
  id: string;
  name: string;
  permalink: string;
  parent_id: string | null;
}

export interface Line {
  id: string;
  variant_id: string;
  product_id: string;
  quantity: number;
  price: Decimal;
  amount: Decimal;
  name: string;
  sku: string | null;
  options_text: string;
}

export interface Requirement {
  code: string;
  step: string;
}

export interface Address {
  first_name?: string | null;
  last_name?: string | null;
  address1?: string | null;
  address2?: string | null;
  city: string;
  state_code?: string | null;
  postal_code?: string | null;
  country_code: string;
}

export interface Payment {
  id: string;
  payment_method_id: string;
  status: string;
  amount: Decimal;
  currency: string;
  outcome_unknown: boolean;
  payment_method: { id: string; name: string };
}

export type FulfillmentType = "shipping" | "pickup" | "digital";

export interface DeliveryRate {
  id: string;
  delivery_method_id: string;
  name: string;
  cost: Decimal;
  total: Decimal;
  selected: boolean;
  /** A calendar date such as "2027-01-04". */
  estimated_delivery_date: string | null;
}

export interface PickupLocation {
  id: string;
  name: string;
  address1: string | null;
  address2: string | null;
  city: string | null;
  state_code: string | null;
  postal_code: string | null;
  country_code: string | null;
  phone: string | null;
  pickup_instructions: string | null;
  pickup_ready_in_minutes: number | null;
}

export interface CartFulfillment {
  id: string;
  fulfillment_type: FulfillmentType;
  currency: string;
  cost: Decimal;
  total: Decimal;
  selected_delivery_rate_id: string | null;
  delivery_rates: DeliveryRate[];
  pickup_location?: PickupLocation | null;
}

/** A discount or fee. `amount` is a non-negative magnitude. */
export interface Adjustment {
  id: string;
  label: string;
  amount: Decimal;
}

export interface TaxLine {
  id: string;
  name: string;
  /** A fraction such as "0.1". */
  rate: Decimal;
  amount: Decimal;
  included: boolean;
}

export interface Totals {
  currency: string;
  item_total: Decimal;
  delivery_total: Decimal;
  discount_total: Decimal;
  fee_total: Decimal;
  included_tax_total: Decimal;
  additional_tax_total: Decimal;
  total: Decimal;
  amount_due: Decimal;
  gift_card_total?: Decimal;
  store_credit_total?: Decimal;
  discounts: Adjustment[];
  fees: Adjustment[];
  tax_lines: TaxLine[];
}

export interface DiscountCode {
  code: string;
  status: "applied" | "pending";
  kind?: "coupon" | "gift_card";
}

export interface GiftCardBalance {
  id: string;
  code: string;
  status: string;
  currency: string;
  amount: Decimal;
  amount_used: Decimal;
  amount_remaining: Decimal;
  expires_at: string | null;
  expired: boolean;
}

export interface StoreCreditBalance {
  id: string;
  currency: string;
  amount: Decimal;
  amount_used: Decimal;
  amount_remaining: Decimal;
  created_at: string;
}

export interface Cart extends Totals {
  id: string;
  email: string | null;
  total_quantity: number;
  totals_stale: boolean;
  delivery_method_id: string | null;
  preferred_stock_location_id?: string | null;
  shipping_address: (Address & { id: string }) | null;
  customer_id: string | null;
  company_id?: string | null;
  channel_id?: string | null;
  po_number?: string | null;
  po_number_required?: boolean;
  current_step: string;
  completed_steps: string[];
  completed_at: string | null;
  order_id: string | null;
  requirements: Requirement[];
  items: Line[];
  payments: Payment[];
  fulfillments: CartFulfillment[];
  discount_codes: DiscountCode[];
}

export interface CreatedCart extends Cart {
  token: string;
}

export interface CartUpdate {
  email?: string;
  shipping_address?: Address;
  /** A saved address of the signed-in customer who owns the cart. */
  shipping_address_id?: string;
  delivery_method_id?: string;
  /** The pickup location; null returns the cart to shipping. */
  preferred_stock_location_id?: string | null;
  po_number?: string | null;
}

export interface DeliveryMethod {
  id: string;
  name: string;
  code: string | null;
  fulfillment_type: FulfillmentType;
  estimated_transit_business_days_min: number | null;
  estimated_transit_business_days_max: number | null;
  is_default: boolean;
}

export interface PaymentMethod {
  id: string;
  name: string;
  description: string | null;
  provider: string;
  session_required: boolean;
  source_required: boolean;
  storefront_adapter: string | null;
}

export interface PaymentSession {
  id: string;
  status: string;
  amount: Decimal;
  currency: string;
  payment_method_id: string;
  cart_id: string;
  order_id: string | null;
  external_id: string | null;
  client_data: { redirect_url?: string } & Record<string, unknown>;
  expires_at: string | null;
  failure_kind: string | null;
  payment: Payment | null;
}

export interface Order extends Totals {
  id: string;
  number: string;
  status: string;
  payment_status: string;
  fulfillment_status: string;
  cart_id: string | null;
  company_id?: string | null;
  channel_id?: string | null;
  po_number?: string | null;
  email: string | null;
  total_quantity: number;
  completed_at: string | null;
  canceled_at: string | null;
  created_at: string;
  items: Line[];
  payments: Payment[];
  shipping_address?: (Address & { id: string }) | null;
  fulfillments?: OrderFulfillment[];
  digital_links?: DigitalLink[];
}

export interface DigitalLink {
  id: string;
  order_id: string;
  line_item_id: string;
  digital_asset_id: string;
  filename: string;
  content_type: string;
  byte_size: number;
  access_counter: number;
  /** Downloads allowed in all; null is unlimited. */
  authorized_clicks: number | null;
  expires_at: string | null;
  expired: boolean;
  access_limit_exceeded: boolean;
  authorizable: boolean;
  token: string;
  download_url: string;
}

export interface Delivery {
  id: string;
  tracking_number: string;
  carrier: string | null;
  status: string;
  delivered_at: string | null;
  tracking_url?: string | null;
}

export interface OrderFulfillment {
  id: string;
  number: string;
  status: string;
  fulfillment_type: FulfillmentType;
  currency: string;
  cost: Decimal;
  total: Decimal;
  delivery_method_name: string | null;
  tracking_number: string | null;
  carrier: string | null;
  items: { id: string; line_item_id: string; variant_id: string; name: string; quantity: number; status: string }[];
  deliveries: Delivery[];
  fulfilled_at: string | null;
  delivered_at: string | null;
  canceled_at: string | null;
  pickup_location?: PickupLocation | null;
}

export type OrderSummary = Pick<
  Order,
  "id" | "number" | "status" | "payment_status" | "fulfillment_status" | "cart_id" | "email" | "currency" | "item_total" |
  "delivery_total" | "discount_total" | "additional_tax_total" | "total" | "total_quantity" | "completed_at" | "canceled_at" | "created_at"
>;

export interface Session {
  access_token: string;
  customer_id: string;
  /** Seconds until the access token expires. */
  expires_in: number;
  refresh_token: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  first_name?: string;
  last_name?: string;
}

export interface Customer {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  full_name: string | null;
  phone: string | null;
  default_billing_address_id: string | null;
  default_shipping_address_id: string | null;
}

export interface SavedAddressInput extends Address {
  label?: string | null;
  is_default_billing?: boolean;
  is_default_shipping?: boolean;
}

export interface SavedAddress extends SavedAddressInput {
  id: string;
  is_default_billing: boolean;
  is_default_shipping: boolean;
  created_at: string;
  updated_at: string;
}

export interface Completed {
  kind: "order";
  order: Order;
}

export interface ReturnReason {
  id: string;
  name: string;
}

export interface ReturnLine {
  id: string;
  fulfillment_item_id: string;
  line_item_id: string;
  variant_id: string;
  quantity: number;
  received_quantity: number;
  resellable_quantity: number;
  pre_tax_amount: Decimal;
  included_tax_total: Decimal;
  additional_tax_total: Decimal;
}

/** Store return. The list and create responses omit the staff memo. */
export interface OrderReturn {
  id: string;
  number: string;
  order_id: string;
  stock_location_id: string;
  reason_id: string | null;
  status: string;
  currency: string;
  refund_method: string | null;
  settlement_amount: Decimal | null;
  settlement_status: string | null;
  refund_total: Decimal;
  refundable_total: Decimal;
  restocked: number;
  lines: ReturnLine[];
}

export interface ReturnRequest {
  items: { fulfillment_item_id: string; quantity: number }[];
  reason_id?: string;
  memo?: string;
}
