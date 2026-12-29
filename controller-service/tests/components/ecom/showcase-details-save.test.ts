import { describe, expect, it } from 'vitest'
import { saveRequest } from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/useShowcaseDetails'
import { formFromSite } from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/model'
import type { ClientSite } from '@controller/lib/showcase-builder/site'

// The details form autosaves the business and, once the owner has changed it, the content. The page's words and the
// wishes kept for a custom design belong to the design step: the form's copy of them may be old, so it never sends
// them and the server keeps its own.

const site = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'morning-crumb',
  status: 'draft',
  hasPage: false,
  business: { name: 'Morning Crumb', phone: '+919876543210' },
  content: {
    services: [],
    work: [],
    reviews: [],
    stats: [],
    faqs: [],
    words: { headline: 'An old headline' },
    wishes: [{ text: 'A moving header', at: '2026-12-29T00:00:00.000Z', from: 'portal' }],
  },
} as unknown as ClientSite

const sent = (r: ReturnType<typeof saveRequest>) => JSON.parse(r!.body) as { content?: Record<string, unknown> }

describe('saveRequest', () => {
  it('sends the content the owner changed, without the words and wishes of the design step', () => {
    const f = formFromSite(site)
    const r = saveRequest({ ...f, content: { ...f.content, services: [{ title: 'Sourdough' }] } }, { site, slug: { state: 'ok' } }, f.content)
    expect(r?.sendContent).toBe(true)
    expect(sent(r).content?.services).toEqual([{ title: 'Sourdough' }])
    expect(sent(r).content).not.toHaveProperty('words')
    expect(sent(r).content).not.toHaveProperty('wishes')
  })

  it('sends no content when only the details changed', () => {
    const f = formFromSite(site)
    const r = saveRequest({ ...f, business: { ...f.business, hours: '7 am to 7 pm' } }, { site, slug: { state: 'ok' } }, f.content)
    expect(r?.sendContent).toBe(false)
    expect(sent(r)).not.toHaveProperty('content')
  })
})
