import { describe, it, expect, vi } from 'vitest'

vi.mock('../src/db.js', () => ({ db: { query: vi.fn() } }))
vi.mock('../src/pools.js', () => ({ poolsForTenant: vi.fn() }))

import { db } from '../src/db'
import { poolsForTenant } from '../src/pools'
vi.mock('../src/providers/twilio.js', () => ({ twilioConfigured: vi.fn(() => false), normalizePhone: (x: string) => x }))
vi.mock('../src/providers/aws.js', () => ({ awsSmsConfigured: vi.fn(() => false), awsWhatsAppConfigured: vi.fn(() => false) }))
import { twilioConfigured } from '../src/providers/twilio.js'
import { awsSmsConfigured, awsWhatsAppConfigured } from '../src/providers/aws.js'
import { messagingProvider, smsDltEntityId, invalidateProviderPolicy } from '../src/providers/policy'

const store = (settings: Record<string, string>) => {
  const pool = { query: vi.fn(async () => ({ rows: Object.entries(settings).map(([key, value]) => ({ key, value })) })) }
  vi.mocked(poolsForTenant).mockResolvedValue({ pool, pools: { tenant: pool, platform: db } } as any)
}

describe('messagingProvider', () => {
  it('takes the tenant row over the platform default, then the store Site Controls choice', async () => {
    const settings = [
      { tenant_id: null, key: 'sms_provider', value: 'aws' },
      { tenant_id: 'a1', key: 'sms_provider', value: 'twilio' },
    ]
    vi.mocked(db.query).mockImplementation((async (_sql: string, [tid]: string[]) =>
      ({ rows: settings.filter(r => !r.tenant_id || r.tenant_id === tid) })) as any)
    store({ feature_whatsapp_provider: 'aws' })
    expect(await messagingProvider('a1', 'sms')).toBe('twilio')
    expect(await messagingProvider('a1', 'whatsapp')).toBe('aws')
    expect(await messagingProvider('a2', 'sms')).toBe('aws')
  })

  it('falls back to Twilio when nothing is set or the lookup fails', async () => {
    vi.mocked(db.query).mockRejectedValue(new Error('control plane down'))
    vi.mocked(poolsForTenant).mockRejectedValue(new Error('no tenant'))
    expect(await messagingProvider('b1', 'sms')).toBe('twilio')
    expect(await messagingProvider('b1', 'whatsapp')).toBe('twilio')
  })
})

describe('messagingProvider fallback', () => {
  const choose = (sms: string, whatsapp: string) => {
    invalidateProviderPolicy()
    vi.mocked(db.query).mockResolvedValue({ rows: [{ tenant_id: null, key: 'sms_provider', value: sms }, { tenant_id: null, key: 'whatsapp_provider', value: whatsapp }] } as any)
  }
  const ready = (t: boolean, sms: boolean, wa: boolean) => {
    vi.mocked(twilioConfigured).mockReturnValue(t)
    vi.mocked(awsSmsConfigured).mockReturnValue(sms)
    vi.mocked(awsWhatsAppConfigured).mockReturnValue(wa)
  }

  it('uses AWS when chosen and configured', async () => {
    choose('aws', 'aws'); ready(true, true, true)
    expect(await messagingProvider('f1', 'sms')).toBe('aws')
    expect(await messagingProvider('f1', 'whatsapp')).toBe('aws')
  })

  it('falls back to Twilio when AWS is chosen but not configured, and to AWS when Twilio is chosen but not configured', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    choose('aws', 'aws'); ready(true, false, false)
    expect(await messagingProvider('f2', 'sms')).toBe('twilio')
    expect(await messagingProvider('f2', 'whatsapp')).toBe('twilio')
    choose('twilio', 'twilio'); ready(false, true, true)
    expect(await messagingProvider('f2', 'sms')).toBe('aws')
    expect(await messagingProvider('f2', 'whatsapp')).toBe('aws')
  })

  it('keeps the choice when neither is configured', async () => {
    choose('aws', 'twilio'); ready(false, false, false)
    expect(await messagingProvider('f3', 'sms')).toBe('aws')
    expect(await messagingProvider('f3', 'whatsapp')).toBe('twilio')
  })
})

describe('smsDltEntityId', () => {
  it('takes the tenant row over the platform default, and is empty when unset or the lookup fails', async () => {
    const settings = [
      { tenant_id: null, value: 'PLAT' },
      { tenant_id: 'd1', value: ' TEN ' },
    ]
    vi.mocked(db.query).mockImplementation((async (_sql: string, [tid]: string[]) =>
      ({ rows: settings.filter(r => !r.tenant_id || r.tenant_id === tid) })) as any)
    expect(await smsDltEntityId('d1')).toBe('TEN')
    expect(await smsDltEntityId('d2')).toBe('PLAT')
    expect(await smsDltEntityId()).toBe('PLAT')
    vi.mocked(db.query).mockRejectedValue(new Error('down'))
    expect(await smsDltEntityId('d3')).toBe('')
  })
})
