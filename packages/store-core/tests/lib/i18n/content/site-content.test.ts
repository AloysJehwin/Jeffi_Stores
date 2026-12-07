import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/i18n/content/overlay', () => ({
  PRODUCT_CARD: [],
  PRODUCT_PAGE: [],
  CATEGORY: [],
  CATEGORY_PAGE: [],
  localizeOne: vi.fn(async (row: unknown) => row ?? null),
  localizeGroups: vi.fn(async (rows: unknown[]) => rows),
  contentLocaleForRequest: vi.fn(async () => null),
  localizeRows: vi.fn(async (rows: unknown[]) => rows),
}))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []) }))
vi.mock('@/lib/legals/store-policies', () => ({
  getStorePolicies: vi.fn(async () => [
    { slug: 'returns', title: 'Returns', description: 'How returns work.', lastUpdated: '2026-01-01', sections: [{ heading: 'Window', body: 'Within 7 days.' }] },
    { slug: 'privacy', title: 'Privacy', description: 'Your data.', lastUpdated: '2026-01-01', sections: [] },
  ]),
  POLICY_INPUT_KEYS: ['business_name', 'business_email'],
  invalidateStorePolicies: vi.fn(),
}))
vi.mock('@/lib/i18n/content/job', () => ({ translateAfterSave: vi.fn(async () => {}) }))
vi.mock('@/lib/catalog/site-controls', () => ({
  getStorefrontContent: vi.fn(async () => ({ metaTagline: 'Fresh daily', metaDescription: '', aboutCopy: 'We bake.', businessHours: '', statsJson: '' })),
}))

import { contentLocaleForRequest, localizeRows as _localizeRows } from '@/lib/i18n/content/overlay'
import { invalidateStorePolicies } from '@/lib/legals/store-policies'
import { translateAfterSave } from '@/lib/i18n/content/job'
import { queryMany as _queryMany } from '@/lib/shared/db'
import {
  STORE_TEXT_ID,
  loadPolicies,
  loadSectionRows,
  loadSitePages,
  loadStoreTexts,
  localizePolicies,
  localizeSectionRows,
  localizeSitePage,
  policyIds,
  queuePolicyTranslations,
  queueSettingTranslations,
  shopperPolicies,
  shopperPolicyBySlug,
  siteTranslationTargets,
  storeTextIds,
  toSource,
  translateWalks,
} from '@/lib/i18n/content/site-content'
import { walkSectionRow } from '@/lib/site/translatable'

const localizeRows = vi.mocked(_localizeRows)
const queryMany = vi.mocked(_queryMany)

// The overlay as the real one behaves: each proxy row gets the stored text of the asked fields.
const stored = (byId: Record<string, Record<string, string>>) =>
  localizeRows.mockImplementation((async (rows: Record<string, string>[], _locale: string, specs: { fields?: string[] }[]) =>
    rows.map(r => {
      const hits = Object.fromEntries((specs[0].fields ?? []).filter(f => byId[r.id]?.[f]).map(f => [f, byId[r.id][f]]))
      return Object.keys(hits).length ? { ...r, ...hits } : r
    })) as never)

beforeEach(() => {
  vi.clearAllMocks()
  localizeRows.mockImplementation((async (rows: unknown[]) => rows) as never)
  queryMany.mockResolvedValue([])
})

describe('toSource', () => {
  it('keeps the first text of a key, with its label', () => {
    const label = { group: 'faq', part: 'q', n: 1 }
    expect(toSource('7', [{ key: 'a', text: 'One', kind: 'short', label }, { key: 'a', text: 'Two', kind: 'short', label }, { key: 'b', text: 'Three', kind: 'long', label }])).toEqual({
      id: '7',
      values: { a: 'One', b: 'Three' },
      labels: { a: label, b: label },
    })
  })
})

describe('translateWalks', () => {
  const rows = [
    { id: '1', type: 'product_row', title: 'Best sellers', config: { tabs: [{ label: 'Tools', slug: 'tools' }] } },
    { id: '2', type: 'hero', title: 'Big sale', config: {} },
  ]
  const items = rows.map(r => ({ id: r.id, value: r, walk: (v: Parameters<typeof walkSectionRow>[1]) => walkSectionRow(r, v) }))

  it('does nothing without a language', async () => {
    expect(await translateWalks('homepage_section', items, null)).toEqual(rows)
    expect(localizeRows).not.toHaveBeenCalled()
  })

  it('looks every key up at once and puts the hits back', async () => {
    stored({ '1': { 'config.tabs.0.label': 'औज़ार' } })
    const out = await translateWalks('homepage_section', items, 'hi')
    expect(localizeRows).toHaveBeenCalledTimes(1)
    expect(localizeRows.mock.calls[0][2]).toEqual([{ entity: 'homepage_section', fields: ['title', 'config.tabs.0.label'] }])
    expect(out[0].config).toEqual({ tabs: [{ label: 'औज़ार', slug: 'tools' }] })
    expect(out[0].title).toBe('Best sellers')
    expect(out[1]).toBe(rows[1])
  })

  it('localizes section rows and pages through the same walk', async () => {
    stored({ '2': { title: 'बड़ी सेल' } })
    expect((await localizeSectionRows(rows, 'hi'))[1].title).toBe('बड़ी सेल')
    stored({ p1: { title: 'हमारे बारे में', 'b.t1.heading': 'कहानी' } })
    const page = { id: 'p1', title: 'About us', doc: { schemaVersion: 1, order: ['t1'], blocks: { t1: { id: 't1', type: 'rich_text', v: 1, props: { heading: 'Story', body: '' } } } } }
    const out = await localizeSitePage(page, 'hi')
    expect(out.title).toBe('हमारे बारे में')
    expect(out.doc.blocks.t1.props.heading).toBe('कहानी')
  })
})

describe('sources', () => {
  it('reads published pages and their block text', async () => {
    queryMany.mockResolvedValueOnce([{ id: 'p1', title: 'About', published_doc: { order: ['t1'], blocks: { t1: { id: 't1', type: 'rich_text', props: { heading: 'Story', body: 'We began.' } } } } }] as never)
    const [src] = await loadSitePages(['p1'])
    expect(src.values).toEqual({ title: 'About', 'b.t1.heading': 'Story', 'b.t1.body': 'We began.' })
    expect(src.labels?.['b.t1.heading']).toEqual({ group: 'rich_text', part: 'heading', n: null })
  })

  it('reads live section rows unless asked for all', async () => {
    await loadSectionRows(['1'])
    expect(String(queryMany.mock.calls[0][0])).toContain('is_active = true')
    await loadSectionRows(['1'], { liveOnly: false })
    expect(String(queryMany.mock.calls[1][0])).not.toContain('is_active')
  })

  it('has one store text record and a record per policy', async () => {
    expect(await storeTextIds()).toEqual([STORE_TEXT_ID])
    expect((await loadStoreTexts([STORE_TEXT_ID]))[0].values).toEqual({ meta_tagline: 'Fresh daily', about_copy: 'We bake.' })
    expect(await loadStoreTexts(['other'])).toEqual([])
    expect(await policyIds()).toEqual(['returns', 'privacy'])
    const [returns] = await loadPolicies(['returns'])
    expect(returns.values).toEqual({ title: 'Returns', description: 'How returns work.', 's.0.heading': 'Window', 's.0.body': 'Within 7 days.' })
  })

  it('localizes policies by slug', async () => {
    stored({ returns: { 's.0.body': '7 दिनों में।' } })
    const policies = [{ slug: 'returns', title: 'Returns', description: 'How returns work.', sections: [{ heading: 'Window', body: 'Within 7 days.' }] }]
    expect((await localizePolicies(policies, 'hi'))[0].sections[0].body).toBe('7 दिनों में।')
  })
})

describe('siteTranslationTargets', () => {
  it('lists the store texts and each policy', async () => {
    expect(await siteTranslationTargets('store')).toEqual([
      { entity: 'store_text', id: STORE_TEXT_ID, kind: 'store', title: null },
      { entity: 'store_policy', id: 'returns', kind: 'policy', title: 'Returns' },
      { entity: 'store_policy', id: 'privacy', kind: 'policy', title: 'Privacy' },
    ])
  })

  it('lists live homepage sections and slides', async () => {
    queryMany
      .mockResolvedValueOnce([{ id: '1', type: 'hero', title: 'Sale', surface: 'web', page: 'home', audience: 'store' }] as never)
      .mockResolvedValueOnce([{ id: '5', title: 'Monsoon', surface: 'web', audience: 'store' }] as never)
    expect(await siteTranslationTargets('homepage')).toEqual([
      { entity: 'homepage_section', id: '1', kind: 'hero', title: 'Sale', surface: 'web', audience: 'store', page: 'home' },
      { entity: 'hero_slide', id: '5', kind: 'slide', title: 'Monsoon', surface: 'web', audience: 'store' },
    ])
  })

  it('lists the page-builder pages', async () => {
    queryMany.mockResolvedValueOnce([{ id: '3', audience: 'store', surface: 'web', page_key: 'about', slug: '', title: 'About' }] as never)
    expect(await siteTranslationTargets('pages')).toEqual([
      { entity: 'site_page', id: '3', kind: 'about', title: 'About', surface: 'web', audience: 'store', page: 'about', slug: '' },
    ])
  })
})

describe('policy translations after a settings save', () => {
  it('queues every policy when a field they use changes and the store translates policies', async () => {
    queryMany.mockResolvedValueOnce([{ one: 1 }] as never)
    await queueSettingTranslations(['business_name'])
    expect(invalidateStorePolicies).toHaveBeenCalled()
    expect(translateAfterSave).toHaveBeenCalledWith('store_policy', ['returns', 'privacy'])
    expect(translateAfterSave).not.toHaveBeenCalledWith('store_text', expect.anything())
  })

  it('leaves a store that never translated policies to the backfill', async () => {
    await queuePolicyTranslations(['business_email'])
    expect(invalidateStorePolicies).toHaveBeenCalled()
    expect(translateAfterSave).not.toHaveBeenCalled()
  })

  it('ignores keys no policy reads', async () => {
    await queuePolicyTranslations(['min_order_amount'])
    expect(invalidateStorePolicies).not.toHaveBeenCalled()
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('still queues the store texts for their own keys', async () => {
    await queueSettingTranslations(['meta_tagline'])
    expect(translateAfterSave).toHaveBeenCalledWith('store_text', [STORE_TEXT_ID])
    expect(invalidateStorePolicies).not.toHaveBeenCalled()
  })
})

describe('shopper policies', () => {
  it("honours the request's explicit language (the app's ?locale=)", async () => {
    await shopperPolicies('ta')
    expect(contentLocaleForRequest).toHaveBeenCalledWith('ta')
    await shopperPolicyBySlug('returns', 'hi')
    expect(contentLocaleForRequest).toHaveBeenLastCalledWith('hi')
  })
})
