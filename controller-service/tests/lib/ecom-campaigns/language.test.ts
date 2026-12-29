import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ q: vi.fn(), send: vi.fn(), provider: vi.fn(async () => 'twilio') }))
vi.mock('@/lib/tenant-registry', async o => ({ ...(await o<any>()), controlPlanePool: () => ({ query: m.q }) }))
vi.mock('@/lib/messaging/wa-provider', async o => ({ ...(await o<any>()), activeWhatsAppProvider: m.provider }))
vi.mock('@/lib/shared/send-by-template', async o => ({ ...(await o<any>()), sendByTemplate: m.send }))

import { approvedLanguages, languageOf } from '@controller/lib/ecom-campaigns/language'
import { deliver, renderStep } from '@controller/lib/ecom-campaigns/send'

const step = { id: 'a', delayHours: 0, when: 'all' as const, whatsapp: { slug: 'merchants/owner_checkin', vars: { 1: '{firstName}', 2: '{company}' } } }
const contact = (over: Record<string, unknown> = {}) => ({ name: 'Asha K', email: null, phone: '+919000000001', company: 'Asha Textiles', city: null, ...over })
const options = { token: 't'.repeat(24), campaign: 'Check-in', track: true }

beforeEach(() => {
  m.q.mockReset()
  m.send.mockReset().mockResolvedValue({ status: 'sent', providerSid: 'SM1', locale: 'ta' })
})

describe('the language of a campaign message', () => {
  it('reads a code or a name from the Language column; one we lack is English, no column is left to the saved one', () => {
    const of = (language?: string) => languageOf({ fields: language === undefined ? {} : { language } })
    expect(['ta', 'hi-IN', 'Tamil', ' தமிழ் ', 'Punjabi'].map(of)).toEqual(['ta', 'hi', 'ta', 'ta', 'en'])
    expect([of(), of(''), languageOf({ fields: null })]).toEqual([undefined, undefined, undefined])
  })

  it('lists the other languages a template is approved in on the number that sends', async () => {
    const row = (slug: string, locale: string, over: Record<string, unknown> = {}) => ({ slug, locale, provider_ref: 'HX1', approval_status: 'approved', ...over })
    m.q.mockResolvedValue({ rows: [row('a', 'ta'), row('a', 'te', { approval_status: 'pending' }), row('a_hi', 'hi'), row('b', 'bn', { provider_ref: null }), row('a', 'pa')] })
    expect([...(await approvedLanguages())]).toEqual([['a', ['hi', 'ta']]])
    m.provider.mockResolvedValueOnce('meta')
    m.q.mockResolvedValue({ rows: [row('a', 'ta'), row('b', 'bn', { meta_status: 'approved' })] })
    expect([...(await approvedLanguages())]).toEqual([['b', ['bn']]])
  })

  it('asks for the language and keeps the one that went out', async () => {
    const r = renderStep(step, 'whatsapp', contact(), options)
    expect(await deliver('whatsapp', step, '+919000000001', r, { campaignId: 'c1', token: options.token, locale: 'ta' })).toEqual({ status: 'sent', providerRef: 'SM1', locale: 'ta' })
    expect(m.send.mock.calls[0][0]).toMatchObject({ locale: 'ta', audience: 'ecom', variables: { 1: 'Asha', 2: 'Asha Textiles' } })
    expect(m.send.mock.calls[0][0].localize).toBeUndefined()
  })

  it('has a word in that language for a missing name', () => {
    const r = renderStep(step, 'whatsapp', contact({ name: null }), options)
    expect(r.variables).toEqual({ 1: 'there', 2: 'Asha Textiles' })
    expect(r.localize!(((k: string) => `<${k}>`) as any, {} as any)).toEqual({ 1: '<fallback.name>', 2: 'Asha Textiles' })
  })
})
