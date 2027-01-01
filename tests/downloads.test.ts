import { describe, expect, it } from "vitest";
import type { DigitalLink } from "@ecom/sdk/types";
import { isDownloadToken, issuedDownloads } from "@/lib/downloads";

describe("downloads", () => {
  it("accepts only complete download tokens", () => {
    expect(isDownloadToken(`${"a".repeat(32)}.${"0".repeat(64)}`)).toBe(true);
    for (const token of ["", "abc", `${"a".repeat(32)}.`, `${"a".repeat(32)}.${"0".repeat(63)}`]) expect(isDownloadToken(token)).toBe(false);
  });

  it("lists links of paid orders", () => {
    const link = (id: string, order_id: string, change: Partial<DigitalLink> = {}) =>
      ({ id, order_id, authorizable: true, expired: false, access_limit_exceeded: false, ...change }) as DigitalLink;
    const links = [link("a", "1"), link("b", "2"), link("c", "1", { authorizable: false }), link("d", "1", { authorizable: false, expired: true })];
    expect(issuedDownloads(links).map((l) => l.id)).toEqual(["a", "b", "d"]);
    expect(issuedDownloads(links, "1").map((l) => l.id)).toEqual(["a", "d"]);
  });
});
