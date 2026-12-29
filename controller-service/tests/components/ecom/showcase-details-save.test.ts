import { describe, expect, it } from 'vitest'
import { saveRequest, withServerCopy } from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/useShowcaseDetails'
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

describe('withServerCopy', () => {
  it('takes what "Write it for me" wrote and keeps the changes not saved yet', () => {
    const base = formFromSite({ ...site, content: { ...site.content, services: [{ title: 'Sourdough' }] } } as ClientSite)
    const fresh = formFromSite({
      ...site,
      business: { ...site.business, profession: 'Bakery', about: 'Bread before the town wakes.' },
      content: { ...base.content, services: [{ title: 'Sourdough', description: 'Slow-risen.' }], faqs: [{ q: 'Eggless?', a: 'Yes.' }] },
    } as ClientSite)
    const mine = { ...base, business: { ...base.business, hours: '7 am to 7 pm' }, content: { ...base.content, reviews: [{ name: 'Asha', quote: 'Lovely buns.' }] } }
    const f = withServerCopy(mine, base, fresh)
    expect(f.business).toMatchObject({ hours: '7 am to 7 pm', profession: 'Bakery', about: 'Bread before the town wakes.' })
    expect(f.content.services).toEqual([{ title: 'Sourdough', description: 'Slow-risen.' }])
    expect(f.content.faqs).toEqual([{ q: 'Eggless?', a: 'Yes.' }])
    expect(f.content.reviews).toEqual([{ name: 'Asha', quote: 'Lovely buns.' }])
    // What the owner typed wins over the server where both changed.
    expect(withServerCopy({ ...mine, business: { ...mine.business, about: 'My own words.' } }, base, fresh).business.about).toBe('My own words.')
  })
})
