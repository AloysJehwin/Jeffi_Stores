// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { getTranslations } from 'next-intl/server'
import { localBusinessJsonLd, previewMetadata, siteMetadata } from '@showcase/lib/seo'

// Live site tags: the page's first picture is the card, else the generated /og.png; always a large twitter card.
// Preview tags: never indexed, the tagline in the description, the token in the image address, no personal details.

const ORIGIN = 'https://site-latte.jeffistores.in'
const t = await getTranslations('showcase')
const site = (over: Record<string, unknown> = {}) =>
  ({
    id: 's-1', slug: 'latte', status: 'live', workspaceSuspended: false, updatedAt: '2026-11-24T10:00:00.000Z',
    business: { name: 'Latte Cafe', tagline: 'Slow coffee', profession: 'Cafe', city: 'Pune', phone: '+91 98765 43210', email: 'a@b.in' },
    content: { services: [], pictures: [] }, theme: null, page: null, ...over,
  }) as any

describe('siteMetadata', () => {
  it('uses the first picture as the card', () => {
    const m = siteMetadata(site({ content: { services: [], pictures: [{ image: '/img/a.jpg' }] } }), ORIGIN, t) as any
    expect(m.openGraph.images).toEqual([{ url: `${ORIGIN}/img/a.jpg` }])
    expect(m.twitter).toMatchObject({ card: 'summary_large_image', images: [`${ORIGIN}/img/a.jpg`] })
  })

  it('falls back to the generated card, also when there is only a logo', () => {
    const v = Date.parse('2026-11-24T10:00:00.000Z')
    const m = siteMetadata(site({ business: { name: 'Latte Cafe', logo: 'https://x.in/logo.png' } }), ORIGIN, t) as any
    expect(m.openGraph.images[0]).toMatchObject({ url: `${ORIGIN}/og.png?v=${v}`, width: 1200, height: 630 })
    expect(m.twitter).toMatchObject({ card: 'summary_large_image', images: [`${ORIGIN}/og.png?v=${v}`] })
  })

  it('shows their mark as the tab and home-screen icon without a logo, and their logo with one', () => {
    const m = siteMetadata(site(), ORIGIN, t) as any
    expect(m.icons.icon).toHaveLength(1)
    expect(m.icons.icon[0].type).toBe('image/svg+xml')
    expect(decodeURIComponent(m.icons.icon[0].url)).toContain('>La</text>')
    expect(m.icons.apple).toBe(`${ORIGIN}/mark.png?v=${Date.parse('2026-11-24T10:00:00.000Z')}`)
    const logo = siteMetadata(site({ business: { name: 'Latte Cafe', logo: '/logo.png' } }), ORIGIN, t) as any
    expect(logo.icons).toEqual({ icon: `${ORIGIN}/logo.png`, apple: `${ORIGIN}/logo.png` })
  })

  it('indexes only a live site', () => {
    expect((siteMetadata(site(), ORIGIN, t) as any).robots).toEqual({ index: true, follow: true })
    expect((siteMetadata(site({ status: 'paused' }), ORIGIN, t) as any).robots).toEqual({ index: false, follow: false })
  })
})

describe('previewMetadata', () => {
  it('is private, describes the new site and links the card with the token', () => {
    const m = previewMetadata(site({ status: 'draft' }), 'a b', ORIGIN, t) as any
    expect(m.title).toBe('Latte Cafe (preview)')
    expect(m.description).toBe('Your new website, made while we talked. Slow coffee')
    expect(m.robots).toEqual({ index: false, follow: false, nocache: true })
    expect(m.referrer).toBe('no-referrer')
    expect(m.openGraph.images[0]).toMatchObject({ url: `${ORIGIN}/preview/og.png?t=a%20b&v=${Date.parse('2026-11-24T10:00:00.000Z')}`, width: 1200, height: 630 })
    expect(m.twitter.card).toBe('summary_large_image')
  })

  it('shows their mark in the tab, or their logo', () => {
    expect((previewMetadata(site(), 'tok', ORIGIN, t) as any).icons.icon[0].url).toMatch(/^data:image\/svg\+xml,/)
    expect((previewMetadata(site({ business: { name: 'Latte Cafe', logo: 'https://x.in/l.png' } }), 'tok', ORIGIN, t) as any).icons).toEqual({ icon: 'https://x.in/l.png' })
  })

  it('carries no phone or email', () => {
    expect(JSON.stringify(previewMetadata(site(), 'tok', ORIGIN, t))).not.toMatch(/98765|a@b\.in/)
  })
})

describe('localBusinessJsonLd', () => {
  const country = (over: Record<string, unknown>) => JSON.parse(localBusinessJsonLd(site(over), ORIGIN)).address?.addressCountry

  it('puts the address in the country the site belongs to, India only when none is known', () => {
    const at = { business: { name: 'Café Lumen', city: 'Lyon', address: '4 rue Mercière' } }
    expect(country({ ...at, country: 'FR' })).toBe('FR')
    expect(country({ ...at, country: 'de' })).toBe('DE')
    expect(country({ ...at, country: 'Not a country' })).toBe('IN')
    expect(country({ ...at, country: null })).toBe('IN')
    expect(country({ business: { name: 'Latte Cafe' }, country: 'FR' })).toBeUndefined()
  })
})
