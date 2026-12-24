import { defineConfig } from "vitest/config"

// Separate from vite.config.ts, because the Cloudflare plugin would try to run the tests inside a Worker.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 20_000,
    hookTimeout: 60_000,
    expect: { poll: { timeout: 8000 } },
  },
})
