import { describe, it, expect, vi, beforeEach } from 'vitest'

// The custom design's round of changes (lib/site/studio/custom-changes.ts): the wishes met by the smallest change that
// does it, words first, then the colours, then at most three sections rewritten one after another; nothing invented,
// and wishes no change of the page meets said so. The AI is stubbed.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/site/studio/ai', async original => ({ ...(await original<object>()), studioBudgetLeft: () => 100, askJson: vi.fn(async () => null) }))
vi.mock('@/lib/site/studio/generate', async original => ({ ...(await original<object>()), tweakSection: vi.fn() }))

import { normalizeTheme } from '@jeffi/site-blocks'
import { askJson, StudioAiDownError, StudioBudgetError } from '@/lib/site/studio/ai'
import { tweakSection } from '@/lib/site/studio/generate'
import { changesPrompt, customChanges, MOST_SECTIONS, NoChangeError, readChanges } from '@/lib/site/studio/custom-changes'
import { templateBrief } from '@/lib/site/themes/template-rules'
import { THEME_PALETTES, themeDirection } from '@/lib/site/themes/catalog'

const brief = templateBrief('minimalist', 'showcase', 1)
const direction = themeDirection('minimalist', THEME_PALETTES.minimalist[0])
const ctx = { brief, direction } as any
const plan = { key: 'showcase:home', sections: [] } as any
const block = (id: string, label: string, hidden = false) => ({ id, type: 'code_section', v: 1, props: { label, source: `<section>${label}</section>` }, ...(hidden ? { visibility: { hidden: true } } : {}) })
const DOC = { schemaVersion: 1, blocks: { a: block('a', 'Hello'), b: block('b', 'What we bake'), h: block('h', 'Old offer', true) }, order: ['a', 'b', 'h'] } as any
const WORDS = { headline: 'Fresh every morning', cta: 'Visit us' }
const plans = (raw: unknown) => vi.mocked(askJson).mockResolvedValueOnce(raw as any)
const rewrites = () => vi.mocked(tweakSection).mockImplementation(async (_c, b, change) => ({ ...b, props: { ...b.props, source: `<section>${change}</section>` } }) as any)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(askJson).mockResolvedValue(null)
  vi.mocked(tweakSection).mockReset()
})

describe('readChanges', () => {
  const ids = new Set(['a', 'b', 'c', 'd'])

  it('keeps two colours, the page’s own sections at most three, one change per section, and words without claims', () => {
    const p = readChanges(
      {
        words: { headline: 'Bread from our oven', lead: 'Rated 4.9 by 500 clients', nonsense: 'x' },
        colours: ['#0f766e', 'teal', '#FACC15', '#000000'],
        sections: [
          { section: 'a', change: 'A bigger photo' },
          { section: 'zz', change: 'Not on this page' },
          { section: 'a', change: 'More space around it' },
          { section: 'b', change: '' },
          { section: 'b', change: 'The breads as a slider' },
          { section: 'c', change: 'Two columns' },
          { section: 'd', change: 'One too many' },
        ],
      },
      ids
    )
    expect(p.words).toEqual({ headline: 'Bread from our oven' })
    expect(p.colours).toEqual(['#0f766e', '#FACC15'])
    expect(p.sections).toEqual([
      { section: 'a', change: 'A bigger photo More space around it' },
      { section: 'b', change: 'The breads as a slider' },
      { section: 'c', change: 'Two columns' },
    ])
    expect(p.sections).toHaveLength(MOST_SECTIONS)
  })

  it('reads nothing from an answer that is not a plan', () => {
    expect(readChanges(null, ids)).toEqual({ words: {}, colours: [], sections: [] })
    expect(readChanges({ words: 'all new', colours: '#0f766e', sections: {} }, ids)).toEqual({ words: {}, colours: [], sections: [] })
  })
})

describe('changesPrompt', () => {
  it('gives the wishes, every word as it reads, the sections and the colours, and asks for words before sections', () => {
    const { system, user } = changesPrompt(['Softer colours', 'Say we bake  at night'], WORDS, [{ id: 'a', label: 'Hello' }], { primary: '#1d4ed8', accent: '#f59e0b' }, 'in English')
    expect(user).toContain('1. Softer colours\n2. Say we bake at night')
    expect(user).toContain('- headline (')
    expect(user).toContain('"Fresh every morning"')
    expect(user).toContain('(not used)')
    expect(user).toContain('- a "Hello"')
    expect(user).toContain('buttons and bands #1d4ed8, accent #f59e0b')
    expect(system).toContain('Write the words in English')
    expect(system).toContain(`at most ${MOST_SECTIONS} sections`)
    expect(system).toContain('Never state a fact the owner did not give')
  })
})

describe('customChanges', () => {
  it('meets a wish about the text with words only, leaving the page and its look as they are', async () => {
    plans({ words: { headline: 'Bread baked at night', cta: 'Visit us' } })
    const made = await customChanges(ctx, plan, DOC, WORDS, ['Say we bake at night'])
    expect(made).toEqual({ page: DOC, words: { headline: 'Bread baked at night', cta: 'Visit us' }, direction: null, theme: null, rewritten: [] })
    expect(tweakSection).not.toHaveBeenCalled()
    expect(vi.mocked(askJson).mock.calls[0][2]).toEqual({ maxTokens: 1500, temperature: 0.2 })
    expect(vi.mocked(askJson).mock.calls[0][1]).not.toContain('Old offer')
  })

  it('meets colours with the look in them, and rewrites the sections in that look, one after another', async () => {
    plans({ colours: ['#0f766e'], sections: [{ section: 'b', change: 'The breads as a slider' }, { section: 'h', change: 'Show it' }, { section: 'a', change: 'A bigger photo' }] })
    rewrites()
    const made = await customChanges(ctx, plan, DOC, WORDS, ['A softer green', 'Breads as a slider', 'A bigger photo'])
    expect(made.direction?.theme.primary).toMatch(/^#[0-9a-f]{6}$/i)
    expect(made.direction?.theme.primary).not.toBe(direction.theme.primary)
    expect(made.theme).toEqual(normalizeTheme(made.direction!.theme))
    expect(made.words).toBeNull()
    expect(vi.mocked(tweakSection).mock.calls.map(c => [c[0].direction, c[1].id, c[2], c[3]])).toEqual([
      [made.direction, 'b', 'The breads as a slider', plan],
      [made.direction, 'a', 'A bigger photo', plan],
    ])
    expect(made.rewritten).toEqual(['b', 'a'])
    expect(made.page.blocks.b.props.source).toBe('<section>The breads as a slider</section>')
    expect(made.page.order).toEqual(DOC.order)
    expect(DOC.blocks.b.props.source).toBe('<section>What we bake</section>')
  })

  it('keeps a section it could not rewrite, and stops at the end of the money', async () => {
    plans({ words: { headline: 'Bread baked at night' }, sections: [{ section: 'a', change: 'A bigger photo' }, { section: 'b', change: 'A slider' }] })
    vi.mocked(tweakSection).mockRejectedValueOnce(new Error('the code did not compile')).mockRejectedValueOnce(new StudioBudgetError())
    const made = await customChanges(ctx, plan, DOC, WORDS, ['Night', 'Photo', 'Slider'])
    expect(made).toMatchObject({ page: DOC, rewritten: [], words: { headline: 'Bread baked at night' } })
    expect(tweakSection).toHaveBeenCalledTimes(2)

    plans({ sections: [{ section: 'a', change: 'A bigger photo' }, { section: 'b', change: 'A slider' }] })
    vi.mocked(tweakSection).mockReset().mockRejectedValueOnce(new StudioBudgetError())
    await expect(customChanges(ctx, plan, DOC, WORDS, ['Photo', 'Slider'])).rejects.toBeInstanceOf(StudioBudgetError)
    expect(tweakSection).toHaveBeenCalledTimes(1)
  })

  it('leaves an outage to the caller', async () => {
    plans({ words: { headline: 'Bread baked at night' }, sections: [{ section: 'a', change: 'A bigger photo' }] })
    vi.mocked(tweakSection).mockRejectedValueOnce(new StudioAiDownError())
    await expect(customChanges(ctx, plan, DOC, WORDS, ['Photo'])).rejects.toBeInstanceOf(StudioAiDownError)
  })

  it('says so when no change of the page meets the wishes, and fails when nothing could be planned', async () => {
    plans({ words: { headline: 'Fresh every morning' }, sections: [{ section: 'zz', change: 'An online shop' }] })
    const err = await customChanges(ctx, plan, DOC, WORDS, ['An online shop']).catch(e => e)
    expect(err).toBeInstanceOf(NoChangeError)
    expect(err.name).toBe('NoChangeError')
    await expect(customChanges(ctx, plan, DOC, WORDS, ['Anything'])).rejects.toThrow('could not be planned')
  })
})
