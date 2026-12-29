import { describe, expect, it } from "vitest";
import { passwordValid, returnPath } from "@/lib/account";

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
