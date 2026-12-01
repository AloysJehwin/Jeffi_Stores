/**
 * Tests for src/lib/razorpay.ts
 *
 * razorpay.ts throws at module-load time when env vars are missing.
 * We therefore use vi.resetModules() + dynamic import in each test so
 * we can control the environment before the module is evaluated.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Provide a stable mock for the razorpay package so we never hit the real SDK
vi.mock('razorpay', () => {
  const Razorpay = vi.fn().mockImplementation(function (opts: any) {
    return { _opts: opts }
  })
  return { default: Razorpay }
})

// Control the razorpay feature flag directly. isRazorpayEnabled() now reads
// from getFeatureFlags() (site-controls) rather than the raw ENABLE_RAZORPAY env.
const mockGetFeatureFlags = vi.fn()
const mockCentral = vi.hoisted(() => vi.fn())
vi.mock('@/lib/integrations/central', () => ({ centralRazorpay: mockCentral }))
vi.mock('@/lib/catalog/site-controls', () => ({
  getFeatureFlags: mockGetFeatureFlags,
}))

beforeEach(() => {
  vi.resetModules()
  // Clear relevant env vars before each test so tests are independent
  delete process.env.RAZORPAY_KEY_ID
  delete process.env.RAZORPAY_KEY_SECRET
  delete process.env.ENABLE_RAZORPAY
  mockGetFeatureFlags.mockReset()
  mockCentral.mockReset()
})

describe('getCentralRazorpay()', () => {
  it('throws when no central account is set', async () => {
    mockCentral.mockResolvedValue(null)
    const { getCentralRazorpay } = await import('@/lib/payments/razorpay')
    await expect(getCentralRazorpay()).rejects.toThrow(/central Razorpay account is not set/)
  })

  it('constructs the instance with the central key_id and key_secret', async () => {
    mockCentral.mockResolvedValue({ key_id: 'rzp_test_key', key_secret: 'rzp_secret' })
    const { default: Razorpay } = await import('razorpay')
    const { getCentralRazorpay } = await import('@/lib/payments/razorpay')
    expect(await getCentralRazorpay()).toBeDefined()
    expect(Razorpay).toHaveBeenCalledWith({ key_id: 'rzp_test_key', key_secret: 'rzp_secret' })
  })
})

describe('isRazorpayEnabled()', () => {
  beforeEach(() => {
    // Provide valid credentials so the module loads
    process.env.RAZORPAY_KEY_ID = 'rzp_test_key'
    process.env.RAZORPAY_KEY_SECRET = 'rzp_secret'
  })

  it('returns false when razorpay feature flag is disabled', async () => {
    mockGetFeatureFlags.mockResolvedValue({ razorpayEnabled: false })
    const { isRazorpayEnabled } = await import('@/lib/payments/razorpay')
    expect(await isRazorpayEnabled()).toBe(false)
  })

  it('returns true when razorpay feature flag is enabled', async () => {
    mockGetFeatureFlags.mockResolvedValue({ razorpayEnabled: true })
    const { isRazorpayEnabled } = await import('@/lib/payments/razorpay')
    expect(await isRazorpayEnabled()).toBe(true)
  })

  it('delegates the enabled decision to getFeatureFlags', async () => {
    mockGetFeatureFlags.mockResolvedValue({ razorpayEnabled: true })
    const { isRazorpayEnabled } = await import('@/lib/payments/razorpay')
    await isRazorpayEnabled()
    expect(mockGetFeatureFlags).toHaveBeenCalledTimes(1)
  })
})
