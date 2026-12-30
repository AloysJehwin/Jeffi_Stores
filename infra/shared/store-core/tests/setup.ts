import { vi, beforeEach, afterEach } from 'vitest'
import { resetResilience } from '../../resilience/src'
import { handleCancelledAnimations } from './helpers/web-animations'

handleCancelledAnimations()

// The limit is for a test that hangs. Some render whole sites, and one CI machine is half as fast as the next.
vi.setConfig({ testTimeout: 20_000 })

// Reset all mocks between tests
beforeEach(() => {
  vi.clearAllMocks()
  // Circuit breakers are per process: one test's failures must not refuse the next test's calls.
  resetResilience()
})

afterEach(() => {
  vi.restoreAllMocks()
})

// next-intl answers in English without a provider (see next-intl.ts).
vi.mock('next-intl', async () => (await import('./helpers/next-intl')).client)
vi.mock('next-intl/server', async () => (await import('./helpers/next-intl')).server)

// Last, so that Testing Library cleans up before the mocks above are restored.
if (typeof document !== 'undefined') (await import('./helpers/react-settled')).waitForReact()
