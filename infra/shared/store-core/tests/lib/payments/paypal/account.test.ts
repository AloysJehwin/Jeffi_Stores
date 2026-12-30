import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/integrations/resolve', async importOriginal => ({ ...(await importOriginal<any>()), storedPaypalCreds: vi.fn(), storedStripeCreds: vi.fn(async () => null) }))
vi.mock('@/lib/integrations/owner', async importOriginal => ({ ...(await importOriginal<any>()), credentialOwnerId: vi.fn(async () => 't1') }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))

import { currentPaypalAccount, paypalAccountFor, paypalConnected, paypalOffered } from '@/lib/payments/paypal/account'
import { onlineMethodsAbroad } from '@/lib/payments/online-abroad'
import { storedPaypalCreds } from '@/lib/integrations/resolve'
import { getStoreRegion } from '@/lib/region/store-region-server'

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const saved = { client_id: 'cid', secret: 's', webhook_id: 'WH-1', mode: 'sandbox' as const }

describe('the store\'s PayPal account', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('PAYPAL_PAYMENTS', 'sandbox')
    vi.stubEnv('STRIPE_PAYMENTS', 'off')
    vi.mocked(getStoreRegion).mockResolvedValue(GERMANY as any)
    vi.mocked(storedPaypalCreds).mockResolvedValue(saved)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('asks nothing while the switch is off', async () => {
    vi.stubEnv('PAYPAL_PAYMENTS', 'off')
    expect(await paypalOffered()).toBe(false)
    expect(await currentPaypalAccount()).toBeNull()
    expect(await paypalConnected('t1')).toBe(false)
    expect(await onlineMethodsAbroad('t1')).toEqual({ stripe: false, paypal: false })
    expect(storedPaypalCreds).not.toHaveBeenCalled()
    expect(getStoreRegion).not.toHaveBeenCalled()
  })

  it('is never offered to an Indian store', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'IN', currency: 'INR', isIndia: true } as any)
    expect(await paypalOffered()).toBe(false)
    expect(await currentPaypalAccount()).toBeNull()
  })

  it('takes keys saved under the switch\'s own mode only', async () => {
    expect(await paypalAccountFor('t1')).toMatchObject({ creds: { clientId: 'cid', mode: 'sandbox' }, webhookId: 'WH-1' })
    vi.stubEnv('PAYPAL_PAYMENTS', 'live')
    expect(await paypalAccountFor('t1')).toBeNull()
  })

  it('in a currency PayPal does not take, is not offered at checkout and keeps the manual PayPal', async () => {
    expect(await currentPaypalAccount()).not.toBeNull()
    expect(await onlineMethodsAbroad('t1')).toEqual({ stripe: false, paypal: true })
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'AE', currency: 'AED', isIndia: false } as any)
    expect(await currentPaypalAccount()).toBeNull()
    expect(await paypalConnected('t1')).toBe(false)
  })

  it('without its webhook, counts as not connected', async () => {
    vi.mocked(storedPaypalCreds).mockResolvedValue({ ...saved, webhook_id: undefined })
    expect(await currentPaypalAccount()).toBeNull()
    expect(await paypalConnected('t1')).toBe(false)
  })
})
