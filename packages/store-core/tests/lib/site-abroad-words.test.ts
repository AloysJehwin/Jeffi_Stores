import { describe, expect, it, vi } from 'vitest'

// What a store abroad starts with says nothing only an Indian shop would say; an Indian store's content is untouched.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))

import { saidAbroad, sayAbroad } from '@/lib/site/abroad-words'
import { SLIDE_TEMPLATES, slideTemplate } from '@/lib/site/code/slide-templates'
import { sitePacks } from '@/lib/site/packs'
import { builtInTemplates } from '@/lib/site/templates'
import { themeSite } from '@/lib/site/themes/apply'
import { themePages } from '@/lib/site/themes/pages'
import { STORE_TEMPLATES } from '@/lib/site/themes/templates/index'
import { GENERIC_SAMPLE, themeSample } from '@/lib/site/themes/sample'

const INDIAN = /pin ?codes?|\bGST|\bUPI\b|cash on delivery|\bCOD\b|net ?banking|(?!\$)\p{Sc}|\bIndian?\b|\blakh\b|\bcrore\b|PCI-compliant/iu

/** Every text in the data with an Indian word, with its path. */
function indianTexts(value: unknown, at = ''): string[] {
  if (typeof value === 'string') {
    const m = INDIAN.exec(value)
    return m ? [`${at}: …${value.slice(Math.max(0, m.index - 40), m.index + 40)}…`] : []
  }
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([k, v]) => indianTexts(v, `${at}/${k}`))
}

describe('starter content of a store abroad', () => {
  it('keeps no Indian word in the site packs and page templates', () => {
    expect(indianTexts(builtInTemplates(false))).toEqual([])
    expect(builtInTemplates(false).map(t => t.id)).toEqual(builtInTemplates().map(t => t.id))
  })

  it('keeps none in the ready-made themes, their design notes included', () => {
    for (const [style, file] of Object.entries(STORE_TEMPLATES)) expect({ style, left: indianTexts(sayAbroad(file)) }).toEqual({ style, left: [] })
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

  it('has none in the starter slides', () => {
    expect(SLIDE_TEMPLATES.flatMap(t => indianTexts(slideTemplate(t.id)))).toEqual([])
  })

  it('shows sample reviews from other people', () => {
    const names = (india: boolean) => themeSample(null, { name: 'S' }, null, india).reviews.map(r => r.author)
    expect(names(true)).toEqual(GENERIC_SAMPLE.reviews.map(r => r.author))
    expect(names(false).filter(n => names(true).includes(n))).toEqual([])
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
