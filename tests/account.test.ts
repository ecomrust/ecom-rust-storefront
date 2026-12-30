import { describe, expect, it } from "vitest";
import { addressLines, passwordValid, returnPath, trackingHref } from "@/lib/account";

describe("returnPath", () => {
  it("keeps same-origin paths under the region", () => {
    expect(returnPath("/us/en/checkout/abc?x=1", "/us/en")).toBe("/us/en/checkout/abc?x=1");
    expect(returnPath("/us/en", "/us/en")).toBe("/us/en");
  });

  it("refuses anything that could leave the storefront", () => {
    for (const value of [
      "https://evil.test/us/en", "//evil.test/us/en", "/\\evil.test", "/us/en/../../evil", "/us/en/%2f%2fevil.test",
      "/us/enx", "/us/en/\n", "javascript:alert(1)", "", undefined, ["/us/en"],
    ]) expect(returnPath(value, "/us/en"), String(value)).toBeUndefined();
  });
});

it("accepts passwords of 10 to 128 characters", () => {
  expect(passwordValid("a".repeat(9))).toBe(false);
  expect(passwordValid("a".repeat(10))).toBe(true);
  expect(passwordValid("a".repeat(128))).toBe(true);
  expect(passwordValid("a".repeat(129))).toBe(false);
});

it("links only web tracking addresses", () => {
  expect(trackingHref("https://track.test/1")).toBe("https://track.test/1");
  expect(trackingHref("javascript:alert(1)")).toBeUndefined();
  expect(trackingHref(null)).toBeUndefined();
});

it("formats an address without blank lines", () => {
  expect(addressLines({ first_name: "A", last_name: "B", address1: "1 Main", city: "C", postal_code: "9", country_code: "US" })).toEqual(["A B", "1 Main", "C, 9", "US"]);
});

it("keeps passwords and reset tokens out of development logs", async () => {
  const { default: config } = await import("../next.config");
  const logging = config.logging || {};
  expect(logging.serverFunctions).toBe(false);
  const ignore = typeof logging.incomingRequests === "object" ? (logging.incomingRequests.ignore ?? []) : [];
  expect(ignore.some((pattern) => pattern.test("/us/en/account/reset-password?token=abc"))).toBe(true);
});
