import { defineConfig } from 'vitest/config'

// Times are shown on the phone's clock, so the tests always run in one time zone.
process.env.TZ = 'Europe/Tirane'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'edge-runtime',
    server: { deps: { inline: ['convex-test'] } },
  },
})
