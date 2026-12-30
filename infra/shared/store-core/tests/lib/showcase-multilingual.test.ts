import { describe, it, expect, vi } from 'vitest'

// The Multilingual add-on's pieces: the gate reads a paid line on a running subscription, the site's texts are listed
// and put back under stable keys, and calls go out in bounded chunks.

const query = vi.fn()
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query }), RESERVED_LABELS: new Set<string>() }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: vi.fn() }))

import { chunks, contentHash, MULTILINGUAL_ACTIVE_SQL, resetMultilingualGate, showcaseMultilingualActive, siteTexts, walkSiteTexts } from '@/lib/showcase/multilingual'
import { replaceFrom } from '@/lib/site/translatable'
import { tradeOf, WORD_KEYS, wordsView } from '@/lib/showcase/words'

const site: any = {
  business: { name: 'Latte Cafe', tagline: 'Slow coffee', about: 'We roast daily.' },
  content: { services: [{ title: 'Espresso', description: 'Strong and short' }], work: [], reviews: [{ name: 'Asha', quote: 'Lovely place' }], stats: [], faqs: [{ q: 'Open on Sunday?', a: 'Yes' }] },
  page: null,
}

describe('showcaseMultilingualActive', () => {
  it('needs a workspace, and asks for an active or unfinished ending line on a running subscription', async () => {
    resetMultilingualGate()
    expect(await showcaseMultilingualActive({ id: 's0', tenantId: null })).toBe(false)
    query.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] })
    expect(await showcaseMultilingualActive({ id: 's1', tenantId: 't1' })).toBe(true)
    expect(query).toHaveBeenCalledWith(MULTILINGUAL_ACTIVE_SQL, ['t1', 's1'])
    expect(MULTILINGUAL_ACTIVE_SQL).toContain(`b.status IN ('authenticated', 'active', 'pending')`)
    query.mockResolvedValueOnce({ rows: [] })
    expect(await showcaseMultilingualActive({ id: 's2', tenantId: 't1' })).toBe(false)
  })

  it('is off when the lookup fails', async () => {
    resetMultilingualGate()
    query.mockRejectedValueOnce(new Error('down'))
    expect(await showcaseMultilingualActive({ id: 's3', tenantId: 't1' })).toBe(false)
  })
})

describe('site texts', () => {
  it('lists the business words, not names or numbers, and puts translations back', () => {
    const texts = siteTexts(site)
    const keys = texts.map(t => t.key)
    expect(keys).toEqual(expect.arrayContaining(['biz.tagline', 'biz.about', 'svc.0.title', 'rev.0.quote', 'faq.0.q']))
    expect(keys).not.toContain('biz.name')
    const out = walkSiteTexts(site, replaceFrom(new Map([['biz.tagline', 'Dhimi kaapi']])))
    expect(out.business.tagline).toBe('Dhimi kaapi')
    expect(out.business.name).toBe('Latte Cafe')
    expect(site.business.tagline).toBe('Slow coffee')
  })

  it('translates a ready-made design\'s words, never its trade', () => {
    const designed = { ...site, content: { ...site.content, words: { headline: 'Coffee worth the wait', cta: 'Visit us', trade: 'food' } } }
    expect(siteTexts(designed).map(t => t.key)).toEqual(expect.arrayContaining(['words.headline', 'words.cta']))
    expect(siteTexts(designed).map(t => t.key)).not.toContain('words.trade')
    const out = walkSiteTexts(designed, replaceFrom(new Map([['words.headline', 'Kaapi kaaththirukka thagum']])))
    expect(out.content.words).toEqual({ headline: 'Kaapi kaaththirukka thagum', cta: 'Visit us', trade: 'food' })
  })

  it('translates every word a page with <Words> shows, the starting ones too, and keeps the trade they came from', () => {
    const page = { order: ['w'], blocks: { w: { id: 'w', type: 'code_section', props: { source: '<Words>{w => <h1>{w.headline}</h1>}</Words>' } } } }
    const plain = { ...site, business: { name: 'Latte Cafe', profession: 'Cafe', tagline: 'Slow coffee' }, content: { ...site.content, words: { cta: 'Visit us' } }, page }
    expect(siteTexts(plain).map(t => t.key)).toEqual(expect.arrayContaining(['words.eyebrow', 'words.headline', 'words.lead', 'words.services_title', 'words.cta']))
    const out = walkSiteTexts(plain, (_key, text) => `ta ${text}`)
    const shown = wordsView(out.content.words, out.business)
    for (const k of WORD_KEYS) expect(shown[k]).toMatch(/^ta /)
    expect(out.content.words?.trade).toBe(tradeOf('Cafe', site.content.services))
    expect(plain.content.words).toEqual({ cta: 'Visit us' })
    // A page that never shows them spends nothing on them.
    expect(siteTexts({ ...plain, page: null }).map(t => t.key).filter(k => k.startsWith('words.'))).toEqual(['words.cta'])
  })

  it('hashes the content so an edit changes it', () => {
    const a = contentHash(siteTexts(site))
    const b = contentHash(siteTexts({ ...site, business: { ...site.business, tagline: 'Fast coffee' } }))
    expect(a).not.toBe(b)
  })
})

describe('chunks', () => {
  it('keeps each call bounded by items and characters', () => {
    const items = Array.from({ length: 95 }, () => ({ text: 'x' }))
    expect(chunks(items).map(c => c.length)).toEqual([40, 40, 15])
    expect(chunks([{ text: 'a'.repeat(4000) }, { text: 'b'.repeat(4000) }]).length).toBe(2)
  })
})
