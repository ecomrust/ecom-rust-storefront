import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const from = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: "@ecom/sdk/types", replacement: from("./sdk/typescript/types.ts") },
      { find: "@ecom/sdk", replacement: from("./sdk/typescript/index.ts") },
      { find: "server-only", replacement: from("./node_modules/server-only/empty.js") },
      { find: "@", replacement: from("./src") },
    ],
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
