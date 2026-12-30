import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ q: vi.fn(), deliver: vi.fn(), sync: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: async () => ({ whatsappEnabled: true, smsEnabled: true }) }))
vi.mock('@controller/lib/ecom-campaigns/campaigns', () => ({ getCampaign: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/datasets', () => ({ refreshDataset: m.sync }))
vi.mock('@controller/lib/ecom-campaigns/scenarios/dataset', () => ({ scenarioAudience: async () => ({ dataset_ids: ['d1'], rules: { match: 'all', conditions: [] } }) }))
vi.mock('@controller/lib/ecom-campaigns/templates', () => ({ findTemplate: async () => ({ approved: true }) }))
vi.mock('@controller/lib/ecom-campaigns/suppression', () => ({ pool: () => ({ query: m.q }), suppressedAmong: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/send', () => ({ deliver: m.deliver, renderStep: () => ({}) }))

import { runCampaign } from '@controller/lib/ecom-campaigns/engine'

const campaign = (over = {}) => ({
  id: 'c1', name: 'Plan unpaid', scenario: 'plan_unpaid', segment_id: null, rate_per_minute: 10, daily_limit: null, require_consent: false,
  steps: [{ id: 'a', delayHours: 0, when: 'all', email: { subject: 's', body: 'b' }, whatsapp: { slug: 'merchants/first_payment_waiting' } }], ...over,
}) as any
const person = (consent: string) => ({ id: 'p1', name: 'Asha', email: 'asha@example.com', phone: '+919800000000', fields: {}, consent, destination: 'x', suppressed: false, taken: false, busy: false, addresses: ['asha@example.com', '+919800000000'], owners: null })
const asked = (channel: string) => m.q.mock.calls.find(c => /FROM ecom_campaign_contacts c WHERE/.test(c[0]) && c[1][2] === channel)![0] as string

/** Every read of the people answers with this one, whatever the query says; the claim always succeeds. */
const find = (consent: string) => {
  const served = new Set<string>()
  m.q.mockImplementation(async (sql: string, p: any[]) => {
    if (/FROM ecom_campaign_contacts c WHERE/.test(sql)) return served.has(p[2]) ? { rows: [] } : (served.add(p[2]), { rows: [person(consent)] })
    return { rows: /INSERT INTO ecom_campaign_recipients/.test(sql) ? [{ id: 'r1' }] : [] }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  m.deliver.mockResolvedValue({ status: 'sent' })
  m.sync.mockResolvedValue({ unread: [] })
})

describe('a scenario and the yes to WhatsApp', () => {
  it('asks for it on WhatsApp even when the campaign is open to everyone, and not for email', async () => {
    find('unknown')
    const r = await runCampaign(campaign(), 10, Date.now() + 5_000)
    expect(asked('whatsapp')).toContain("c.consent = 'opted_in'")
    expect(asked('email')).not.toContain("c.consent = 'opted_in'")
    expect(m.deliver.mock.calls.map(c => c[0])).toEqual(['email'])
    expect(r).toMatchObject({ sent: 1, skipped: 1 })
  })

  it('writes once to a person who stands there under two addresses', async () => {
    let read = 0
    m.q.mockImplementation(async (sql: string, p: any[]) => {
      if (/FROM ecom_campaign_contacts c WHERE/.test(sql)) return { rows: p[2] === 'email' && !read++ ? [person('opted_in'), { ...person('opted_in'), id: 'p2', email: 'shop@example.com', destination: 'y', addresses: ['shop@example.com', '+919800000000'] }] : [] }
      return { rows: /INSERT INTO ecom_campaign_recipients/.test(sql) ? [{ id: 'r1' }] : [] }
    })
    expect(await runCampaign(campaign(), 10, Date.now() + 5_000)).toMatchObject({ sent: 1, skipped: 1 })
  })

  it('leaves out who has a shop that cannot be read just now', async () => {
    find('opted_in')
    m.sync.mockResolvedValue({ unread: ['e:asha@example.com'] })
    await runCampaign(campaign(), 10, Date.now() + 5_000)
    const read = m.q.mock.calls.find(c => /FROM ecom_campaign_contacts c WHERE/.test(c[0]))!
    expect(read[0]).toMatch(/NOT \(c\.row_key = ANY\(\$\d+::text\[\]\)\)/)
    expect(read[1]).toContainEqual(['e:asha@example.com'])
  })

  it('writes on both with a yes, reads its people anew first and never counts as finished', async () => {
    find('opted_in')
    const r = await runCampaign(campaign(), 10, Date.now() + 5_000)
    expect(m.sync).toHaveBeenCalledWith('d1')
    expect(m.deliver.mock.calls.map(c => c[0]).sort()).toEqual(['email', 'whatsapp'])
    expect(r.completed).toBeUndefined()
  })
})
