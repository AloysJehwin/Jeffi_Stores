import { defineConfig } from 'vitest/config'
import path from 'path'

// DB-backed API test runner (the jeffi_test tier) — SEPARATE from unit (infra/vitest.config.ts) and the RTL
// integration suite (infra/vitest.integration.config.ts). Run with `npm run test:db` (sets API_DB=1).
// Globs ONLY <app>/integration-tests/api-db/**. Runs SINGLE-THREADED: every test shares the one jeffi_test
// Postgres, so parallel files would stomp each other's rows — fileParallelism:false + singleFork serialize them.
// Node environment (real `pg`); files also carry `// @vitest-environment node`. Aliases/env mirror the others.
const APP_PROJECTS: [string, string][] = [
  ['store-core', 'infra/shared/store-core'],
  ['storefront', 'storefront-service'],
  ['admin', 'admin-service'],
  ['business', 'business-service'],
  ['controller', 'controller-service'],
  ['showcase', 'showcase-service'],
]

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    globals: true,
    environment: 'node',
    fileParallelism: false,
    setupFiles: ['./infra/shared/store-core/integration-tests/db/setup.ts'],
    pool: 'forks',
    // GitHub's machines are at times six times slower: at Vitest's 5 s a test (10 s a hook) sound tests failed a release.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // @ts-expect-error poolOptions not yet in vitest v4 InlineConfig types
    poolOptions: {
      forks: {
        singleFork: true,
      },
    },
    env: {
      JWT_SECRET: 'test-jwt-secret-at-least-32-bytes!!',
      CRON_SECRET: 'test-cron-secret',
      SERVICE_AUTH_SECRET: 'test-service-auth-secret',
      RAZORPAY_WEBHOOK_SECRET: 'test-webhook-secret',
      DELHIVERY_API_KEY: 'test-delhivery-key',
      GOOGLE_CLIENT_ID: 'test-google-client-id',
      // No AI gateway in tests: a closed local port refuses at once, where the default host waits out the 5 s fetch timeout.
      AI_GATEWAY_URL: 'http://127.0.0.1:9',
    },
    // One project per app (and store-core), so CI runs `--project <app>`; with no --project every project runs,
    // the same files the single glob matched.
    projects: APP_PROJECTS.map(([name, dir]) => ({ extends: true as const, test: { name, include: [`${dir}/integration-tests/api-db/**/*.test.{ts,tsx}`] } })),
  },
  resolve: {
    alias: {
      '@controller': path.resolve(__dirname, '../controller-service/src'),
      '@storefront': path.resolve(__dirname, '../storefront-service/src'),
      '@admin': path.resolve(__dirname, '../admin-service/src'),
      '@business': path.resolve(__dirname, '../business-service/src'),
      '@showcase': path.resolve(__dirname, '../showcase-service/src'),
      '@': path.resolve(__dirname, './shared/store-core/src'),
      'server-only': path.resolve(__dirname, '../node_modules/next/dist/compiled/server-only/empty.js'),
    },
  },
})
