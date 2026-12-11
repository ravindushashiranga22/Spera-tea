import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  // Component tests render JSX with React's automatic runtime (Next itself compiles it in the app).
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    // Pure logic runs in Node; component tests opt into jsdom with `@vitest-environment jsdom`.
    environment: "node",
    setupFiles: ["./src/test/setup.ts"],
  },
})
