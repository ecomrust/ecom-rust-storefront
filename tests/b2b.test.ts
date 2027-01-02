import { describe, expect, it } from "vitest";
import { productLd } from "@/components/seo/json-ld";
import { parseListingParams } from "@/lib/utils/listing";

describe("b2b hidden prices", () => {
  it("omits offers from JSON-LD when prices are hidden", () => {
    const product = { name: "Trade Lamp", price: { amount: "9.00", currency: "USD" } };
    expect(productLd(product, true).offers).toBeUndefined();
    expect(productLd(product, false).offers).toEqual({ "@type": "Offer", price: "9.00", priceCurrency: "USD" });
  });

  it("ignores price query values that are not decimals", () => {
    expect(parseListingParams({ price_min: "nope" }).priceMin).toBeUndefined();
  });
});
