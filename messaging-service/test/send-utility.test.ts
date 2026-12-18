import { describe, it, expect, vi, beforeEach } from 'vitest'

// requireUtility: workflow sends go out only as UTILITY templates.
const { pool, meta, PLATFORM } = vi.hoisted(() => {
  const meta: Record<string, { ref: string; category: string; status: string }> = {}
  const pool = {
    query: vi.fn(async (sql: string, p: any[] = []) => {
      const row = sql.includes('FROM wa_meta_templates') ? meta[`${p[0]}|${p[1]}`] : undefined
      return { rows: row && (!sql.startsWith('SELECT ref') || row.status === 'approved') ? [row] : [] }
    }),
  }
  return { pool, meta, PLATFORM: '00000000-0000-0000-0000-000000000000' }
})
vi.mock('../src/db.js', () => ({
  db: {
    query: vi.fn(async (sql: string) => ({
      rows: sql.includes('messaging_addon') ? [{ messaging_addon: 'both', messaging_addon_until: null, senders: ['whatsapp'], meta_wa: false, central: true }] : [],
    })),
  },
  q: vi.fn(async () => []),
  one: vi.fn(async () => ({ id: 'm1', status: 'sent' })),
}))
vi.mock('../src/pools.js', () => ({ poolsForTenant: vi.fn(async () => ({ pool, pools: { tenant: pool, platform: pool } })) }))
vi.mock('../src/templates-v2.js', async orig => ({ ...(await orig<any>()), findBySlugWithDefaults: vi.fn(), findBySlug: vi.fn(async () => null), liveVersion: vi.fn(async () => null) }))
vi.mock('@jeffi/wallet', () => ({ debit: vi.fn(async () => ({ ok: true, charged: true, balance: 100 })), trueUp: vi.fn() }))
vi.mock('../src/providers/policy.js', () => ({ messagingProvider: vi.fn(async () => 'twilio') }))
vi.mock('../src/providers/senders.js', () => ({ tenantSender: vi.fn(async () => null), SenderError: class extends Error {} }))
vi.mock('../src/queue/deliver.js', () => ({ callProvider: vi.fn(async () => ({ ref: 'SM1' })), markSent: vi.fn(), markFailed: vi.fn() }))

import { sendMessage } from '../src/send'
import { findBySlugWithDefaults } from '../src/templates-v2'
import { tenantSender } from '../src/providers/senders'
import { callProvider } from '../src/queue/deliver'
import * as wallet from '@jeffi/wallet'

const template = (category: string | null, locale = 'en', body = 'Hello {{1}}') => ({
  family: { tenant_id: PLATFORM },
  template: { id: 't' },
  variant: { id: 'v', provider_ref: 'HX1', approval_status: 'approved', meta_category: category, locale },
  version: { subject: null, body, blocks: null, layout: 'store' },
})
const send = (slug: string, over: Record<string, unknown> = {}) =>
  sendMessage({ tenantId: PLATFORM, tenantSlug: 'platform', internal: true }, { channel: 'whatsapp', to: '+919999999999', template: slug, variables: { '1': 'Ravi' }, requireUtility: true, ...over } as any)
const library = (category: string | null) => vi.mocked(findBySlugWithDefaults).mockResolvedValue(template(category) as any)
const job = () => vi.mocked(callProvider).mock.calls[0][0]
const refused = { status: 422, code: 'not_utility' }

beforeEach(() => {
  vi.clearAllMocks()
  for (const k of Object.keys(meta)) delete meta[k]
  vi.mocked(tenantSender).mockResolvedValue(null)
})

describe('requireUtility', () => {
  it('refuses a marketing template before anything is charged or sent', async () => {
    library('MARKETING')
    await expect(send('custom/offer')).rejects.toMatchObject(refused)
    expect(wallet.debit).not.toHaveBeenCalled()
    expect(callProvider).not.toHaveBeenCalled()
  })

  it('sends a utility template, and a marketing one when the flag is absent', async () => {
    library('UTILITY')
    await send('order/shipped')
    library('MARKETING')
    await send('custom/offer', { requireUtility: undefined })
    expect(callProvider).toHaveBeenCalledTimes(2)
  })

  it("takes the catalog's category when the library has none, and refuses one nobody classifies", async () => {
    library(null)
    await send('order/shipped')
    await expect(send('cart/abandoned')).rejects.toMatchObject(refused)
    await expect(send('custom/unknown')).rejects.toMatchObject(refused)
    expect(callProvider).toHaveBeenCalledTimes(1)
  })

  it('refuses a raw template reference', async () => {
    library('UTILITY')
    await expect(send('order/shipped', { provider_ref: 'HX9' })).rejects.toMatchObject(refused)
  })

  describe('on a Meta number', () => {
    beforeEach(() => {
      vi.mocked(tenantSender).mockResolvedValue({ provider: 'meta', sender: '+910000000000', config: {} } as any)
      library('UTILITY')
    })

    it('goes by the category Meta holds, even when the catalog says utility', async () => {
      meta['order/shipped|en'] = { ref: 'meta:order_shipped_v1:en', category: 'MARKETING', status: 'approved' }
      await expect(send('order/shipped')).rejects.toMatchObject(refused)
      meta['order/shipped|en'].category = 'UTILITY'
      await send('order/shipped')
      expect(job().providerRef).toBe('meta:order_shipped_v1:en')
    })

    it('still says not approved for a utility template Meta has not approved', async () => {
      meta['order/shipped|en'] = { ref: 'meta:order_shipped_v1:en', category: 'UTILITY', status: 'pending' }
      await expect(send('order/shipped')).rejects.toMatchObject({ status: 422, code: 'template_not_approved' })
    })
  })

  describe('on Twilio or AWS without an approved ref', () => {
    const unapproved = (over: Record<string, unknown> = {}) => {
      const t = template('UTILITY')
      vi.mocked(findBySlugWithDefaults).mockResolvedValue({ ...t, variant: { ...t.variant, provider_ref: null, approval_status: 'unsubmitted', ...over } } as any)
    }
    const notApproved = { status: 422, code: 'template_not_approved' }

    it('says not approved before anything is charged or sent', async () => {
      unapproved()
      await expect(send('outreach/preview_ready')).rejects.toMatchObject(notApproved)
      vi.mocked(tenantSender).mockResolvedValue({ provider: 'aws', sender: '+910000000000', config: {} } as any)
      await expect(send('outreach/preview_ready')).rejects.toMatchObject(notApproved)
      expect(wallet.debit).not.toHaveBeenCalled()
      expect(callProvider).not.toHaveBeenCalled()
    })

    it("sends with the provider's own approved ref", async () => {
      vi.mocked(tenantSender).mockResolvedValue({ provider: 'aws', sender: '+910000000000', config: {} } as any)
      unapproved({ aws_ref: 'aws:outreach_preview_ready:en' })
      await send('outreach/preview_ready')
      expect(job().providerRef).toBe('aws:outreach_preview_ready:en')
    })

    it('sends as before without the flag, and free text is never checked', async () => {
      unapproved()
      await send('outreach/preview_ready', { requireUtility: undefined })
      expect(job().providerRef).toBeUndefined()
      await send('', { template: undefined, body: 'Thanks, noted.' })
      expect(callProvider).toHaveBeenCalledTimes(2)
    })
  })

  it('sends English when the translated copy is not a utility one', async () => {
    vi.mocked(findBySlugWithDefaults).mockImplementation(async (_p, _t, _c, slug, locale) =>
      (slug === 'order/shipped' ? template(locale === 'hi' ? 'MARKETING' : 'UTILITY', locale, locale === 'hi' ? 'नमस्ते {{1}}' : 'Hello {{1}}') : null) as any)
    await send('order/shipped', { locale: 'hi' })
    // WhatsApp {{n}} slots travel as content variables and fill the kept text.
    expect(job().body).toBe('Hello Ravi')
    expect(job().variables).toMatchObject({ '1': 'Ravi' })
  })
})
