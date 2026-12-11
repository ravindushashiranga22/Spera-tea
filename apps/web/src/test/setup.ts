import { afterEach } from "vitest"

// Unmount rendered components between tests (only matters for jsdom component tests).
afterEach(async () => {
  if (typeof document === "undefined") return
  const { cleanup } = await import("@testing-library/react")
  cleanup()
})
