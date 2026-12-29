import { vi, beforeEach, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import { handleCancelledAnimations } from '../tests/helpers/web-animations'

handleCancelledAnimations()

// Shared setup for the integration / UI suite. Mirrors infra/shared/store-core/tests/setup.ts (mock reset) and adds
// RTL DOM cleanup + jest-dom matchers so component tests don't leak rendered DOM between cases.
beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// next-intl answers in English without a provider (see next-intl.ts).
vi.mock('next-intl', async () => (await import('../tests/helpers/next-intl')).client)
vi.mock('next-intl/server', async () => (await import('../tests/helpers/next-intl')).server)

// Last, so that Testing Library cleans up before the mocks above are restored.
if (typeof document !== 'undefined') (await import('../tests/helpers/react-settled')).waitForReact()
