import { describe, expect, it } from 'vitest'
import { saveRequest, withServerCopy } from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/useShowcaseDetails'
import { businessFromForm, formFromSite } from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/model'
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
    const r = saveRequest({ ...f, content: { ...f.content, services: [{ title: 'Sourdough' }] } }, { site, slug: { state: 'ok' } }, f)
    expect(r?.sendContent).toBe(true)
    expect(sent(r).content?.services).toEqual([{ title: 'Sourdough' }])
    expect(sent(r).content).not.toHaveProperty('words')
    expect(sent(r).content).not.toHaveProperty('wishes')
  })

  it('sends no content when only the details changed', () => {
    const f = formFromSite(site)
    const r = saveRequest({ ...f, business: { ...f.business, hours: '7 am to 7 pm' } }, { site, slug: { state: 'ok' } }, f)
    expect(r?.sendContent).toBe(false)
    expect(sent(r)).not.toHaveProperty('content')
  })

  it('sends the form as last loaded or saved as its base, the content only beside the content, none for a new site', () => {
    const f = formFromSite(site)
    const body = (r: ReturnType<typeof saveRequest>) => JSON.parse(r!.body) as { business: unknown; base?: { business: { hours?: string }; content?: Record<string, unknown> } }
    const details = body(saveRequest({ ...f, business: { ...f.business, hours: '7 am to 7 pm' } }, { site, slug: { state: 'ok' } }, f))
    expect(details.base?.business).toEqual(body(saveRequest(f, { site, slug: { state: 'ok' } }, f)).business)
    expect(details.base?.business.hours).not.toBe('7 am to 7 pm')
    expect(details.base).not.toHaveProperty('content')
    const both = body(saveRequest({ ...f, content: { ...f.content, services: [{ title: 'Sourdough' }] } }, { site, slug: { state: 'ok' } }, f))
    expect(both.base?.content?.services).toEqual(f.content.services)
    expect(both.base?.content).not.toHaveProperty('words')
    expect(body(saveRequest(f, { site: null, slug: { state: 'ok' } }, f))).not.toHaveProperty('base')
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

describe('the map link in the details form', () => {
  it('goes back with a save as it came in, trimmed or emptied, and never with the pin or the language', () => {
    const link = 'https://maps.app.goo.gl/AbCd1234'
    const f = formFromSite({ ...site, business: { ...site.business, mapUrl: link, mapPin: { from: link, lat: 13.05, lng: 80.25 }, language: 'ta' } })
    expect(f.business.mapUrl).toBe(link)
    const back = businessFromForm(f.business)
    expect(back.mapUrl).toBe(link)
    expect(back).not.toHaveProperty('mapPin')
    expect(back).not.toHaveProperty('language')
    expect(businessFromForm({ ...f.business, mapUrl: `  ${link} ` }).mapUrl).toBe(link)
    expect(businessFromForm({ ...f.business, mapUrl: '' }).mapUrl).toBe('')
    expect(formFromSite(site).business.mapUrl).toBe('')
  })
})
