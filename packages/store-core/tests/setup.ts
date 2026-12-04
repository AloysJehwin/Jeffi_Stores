import { vi, beforeEach, afterEach } from 'vitest'
import { resetResilience } from '../../resilience/src'

// Reset all mocks between tests
beforeEach(() => {
  vi.clearAllMocks()
  // Circuit breakers are per process: one test's failures must not refuse the next test's calls.
  resetResilience()
})

afterEach(() => {
  vi.restoreAllMocks()
})
