import { describe, expect, it, vi } from 'vitest'

// What a store abroad starts with says nothing only an Indian shop would say; an Indian store's content is untouched.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))

import { saidAbroad, sayAbroad } from '@/lib/site/abroad-words'
import { SLIDE_TEMPLATES, slideTemplate } from '@/lib/site/code/slide-templates'
import { sitePacks } from '@/lib/site/packs'
import { plan, specPage } from '@/lib/site/studio/plan'
import { builtInTemplates } from '@/lib/site/templates'
import { themeSite } from '@/lib/site/themes/apply'
import { themePages } from '@/lib/site/themes/pages'
import { STORE_TEMPLATES } from '@/lib/site/themes/templates/index'
import { GENERIC_SAMPLE, themeSample } from '@/lib/site/themes/sample'
import { SAMPLE_CATALOGS } from '@/lib/site/themes/samples/index'

const INDIAN = /pin ?codes?|\bGST|\bUPI\b|cash on delivery|\bCOD\b|net ?banking|(?!\$)\p{Sc}|\bIndian?\b|\blakh\b|\bcrore\b|PCI-compliant/iu
/** Goods, words and places of the sample catalogues that only India knows. */
const INDIAN_GOODS = /kurta|saree|dupatta|kadai|tawa|thali|\btope\b|dosa|\bdals?\b|katori|sooji|\batta\b|\bchai\b|kheer|chikankari|handloom|neem|amla|bhringraj|kokum|jaipur|patna|himalaya|gharana/i

/** Every text in the data with an Indian word, with its path. */
function indianTexts(value: unknown, at = '', words = [INDIAN]): string[] {
  if (typeof value === 'string') {
    const m = words.map(w => w.exec(value)).find(Boolean)
    return m ? [`${at}: …${value.slice(Math.max(0, m.index - 40), m.index + 40)}…`] : []
  }
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([k, v]) => indianTexts(v, `${at}/${k}`, words))
}

describe('starter content of a store abroad', () => {
  it('keeps no Indian word in the site packs and page templates', () => {
    expect(indianTexts(builtInTemplates(false))).toEqual([])
    expect(builtInTemplates(false).map(t => t.id)).toEqual(builtInTemplates().map(t => t.id))
  })

  it('keeps none in the ready-made themes, their design notes included', () => {
    for (const [style, file] of Object.entries(STORE_TEMPLATES)) expect({ style, left: indianTexts(sayAbroad(file), '', [INDIAN, INDIAN_GOODS]) }).toEqual({ style, left: [] })
  })

  it('compiles every theme page in those words, section for section', async () => {
    const shape = (pages: Awaited<ReturnType<typeof themePages>>) => Object.fromEntries(Object.entries(pages ?? {}).map(([k, d]) => [k, d.order.length]))
    for (const style of Object.keys(STORE_TEMPLATES)) {
      const abroad = await themePages(style, 'store', undefined, false)
      expect(shape(abroad)).toEqual(shape(await themePages(style, 'store')))
      expect(indianTexts(Object.values(abroad ?? {}).map(d => Object.values(d.blocks).map(b => b.props.source)))).toEqual([])
    }
  }, 60_000)

  it("plans a theme for shoppers in the owner's country", async () => {
    const of = async (country?: string) => (await themeSite('minimalist.ocean', 'store', { answers: { storeName: 'S', ...(country && { country }) } }))!
    expect((await of('DE')).brief).toMatchObject({ country: 'DE', audience: 'shoppers in Germany' })
    expect(indianTexts((await of('DE')).plan.pages.flatMap(p => p.sections.map(s => s.intent)))).toEqual([])
    expect((await of()).brief.audience).toBe('shoppers across India')
  }, 60_000)

  it('gives the planner no Indian idea for a section', async () => {
    const brief = (country?: string) => ({ storeName: 'S', summary: '', category: 'tools', audience: 'trade', voice: '', mood: '', references: [], vocabulary: [], seed: 7, ...(country && { country }) }) as never
    const pages = (await plan(brief('DE'), ['store', 'business'])).pages
    // The pick is seeded with the time: many moments, so every idea comes up.
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const ideas = (country?: string) => pages.flatMap(p => Array.from({ length: 40 }, (_, i) => (vi.setSystemTime(i * 1_000_003), specPage(brief(country), p.audience, p.page)!.sections.map(s => s.intent)))).flat()
      expect(indianTexts([...new Set([...ideas('DE'), ...pages.flatMap(p => p.sections.map(s => s.intent))])])).toEqual([])
      expect(ideas().join('\n')).toContain('GST invoices')
    } finally {
      vi.useRealTimers()
    }
  })

  it('has none in the starter slides', () => {
    expect(SLIDE_TEMPLATES.flatMap(t => indianTexts(slideTemplate(t.id)))).toEqual([])
  })

  it('shows sample reviews from other people', () => {
    const names = (india: boolean) => themeSample(null, { name: 'S' }, null, india).reviews.map(r => r.author)
    expect(names(true)).toEqual(GENERIC_SAMPLE.reviews.map(r => r.author))
    expect(names(false).filter(n => names(true).includes(n))).toEqual([])
  })

  it('shows sample products any shopper knows, each with its category, brand and picture', () => {
    for (const category of Object.keys(SAMPLE_CATALOGS)) {
      const of = (india: boolean) => themeSample(category, { name: 'S' }, null, india)
      const { categories, brands, products, reviews, offers = [] } = of(false)
      expect({ category, left: indianTexts({ categories, brands, products, reviews, offers }, '', [INDIAN, INDIAN_GOODS]) }).toEqual({ category, left: [] })
      expect(products.length).toBeGreaterThanOrEqual(12)
      expect(products.filter(p => p.featured).length).toBeGreaterThanOrEqual(4)
      expect(products.filter(p => !categories.some(c => c.slug === p.category) || !brands.some(b => b.slug === p.brand) || !p.images?.length)).toEqual([])
      expect(categories.filter(c => !products.some(p => p.category === c.slug))).toEqual([])
      expect(reviews.length).toBeGreaterThanOrEqual(3)
      expect(products.some(p => p.attributes && 'Origin' in p.attributes)).toBe(false)
      const stored = SAMPLE_CATALOGS[category] as { products: unknown; reviews: unknown }
      expect(of(true)).toMatchObject({ products: stored.products, reviews: stored.reviews })
    }
  })

  it('leaves an Indian store its own words', () => {
    const texts = JSON.stringify(sitePacks())
    expect(texts).toContain('Complimentary shipping across India')
    expect(texts).toContain('Every order carries a GST invoice with your GSTIN.')
  })

  it('says a note without its Indian part', () => {
    expect(saidAbroad('Short, real reviews that show buyers from across India trust the store')).toBe('Short, real reviews that show buyers trust the store')
    expect(saidAbroad('Contact, address and payment (UPI, cards, cash on delivery) beside the order summary.')).toBe('Contact, address and payment beside the order summary.')
  })
})
