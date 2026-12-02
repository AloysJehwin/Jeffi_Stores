import { defineConfig } from 'vitest/config'

// Own 80% gate on every metric (the coverage effort).
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      thresholds: { lines: 80, branches: 80, statements: 80, functions: 80 },
    },
  },
})
