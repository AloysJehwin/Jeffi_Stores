import { describe, expect, it } from 'vitest'
import { saveRequest } from '@controller/app/(ecom)/ecom/onboard/showcase/_builder/useShowcaseDetails'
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
