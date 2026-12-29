import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const sources = [...walk(join(root, "src")), ...walk(join(root, "sdk"))].filter((f) => /\.tsx?$/.test(f));
const read = (file: string) => readFileSync(file, "utf8");

function resolveImport(from: string, spec: string): string | undefined {
  const base =
    spec === "@ecom/sdk" ? join(root, "sdk/typescript/index")
    : spec === "@ecom/sdk/types" ? join(root, "sdk/typescript/types")
    : spec.startsWith("@/") ? join(root, "src", spec.slice(2))
    : spec.startsWith(".") ? resolve(dirname(from), spec)
    : undefined;
  return base && [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((f) => sources.includes(f));
}

/** Modules that end up in the client bundle; server action modules stay on the server. */
function clientGraph(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen;
  const code = read(entry);
  if (code.trimStart().startsWith('"use server"')) return seen;
  seen.add(entry);
  for (const match of code.matchAll(/^(?:import|export)\s+(?!type\s)[^;]*?from\s+"([^"]+)"/gm)) {
    const next = resolveImport(entry, match[1]);
    if (next) clientGraph(next, seen);
  }
  return seen;
}

describe("key isolation", () => {
  it("guards the SDK and every module reading secrets with server-only", () => {
    for (const file of sources) {
      const code = read(file);
      if (/ECOM_(PUBLISHABLE_KEY|API_URL|COOKIE_SECRET)/.test(code)) expect(code, relative(root, file)).toMatch(/^import "server-only";/);
    }
    expect(read(join(root, "sdk/typescript/index.ts"))).toMatch(/^import "server-only";/);
  });

  it("keeps server modules and secrets out of client bundles", () => {
    const clients = sources.filter((f) => read(f).trimStart().startsWith('"use client"'));
    expect(clients.length).toBeGreaterThan(0);
    const graph = new Set<string>();
    for (const file of clients) clientGraph(file, graph);
    for (const file of graph) {
      expect(read(file), relative(root, file)).not.toMatch(/server-only|ECOM_|x-ecom-api-key/i);
    }
  });

  it("exposes no NEXT_PUBLIC_ configuration", () => {
    for (const file of [...sources, join(root, ".env.example")]) expect(read(file)).not.toContain("NEXT_PUBLIC_");
  });
});
