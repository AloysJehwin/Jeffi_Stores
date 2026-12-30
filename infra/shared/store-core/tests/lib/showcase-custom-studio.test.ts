import { describe, it, expect, vi, beforeEach } from 'vitest'

// The custom design's drawing (lib/site/studio/custom.ts): a plan around the owner's wishes with two ideas, each with
// its own opening; the openings written with the free design's opening as the bar and a ready-made header; the rest in
// the chosen look with the opening kept and ready-made sections where no wish concerns them; every word written for the
// idea, none stating a fact nobody gave. The AI is stubbed; the sections compile and check as on a live page.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/site/studio/ai', async original => ({ ...(await original<object>()), studioBudgetLeft: () => 100, chat: vi.fn(), askJson: vi.fn(async () => null) }))

import { askJson, chat } from '@/lib/site/studio/ai'
import { writeSections } from '@/lib/site/studio/generate'
import { customOpenings, customPlan, customRest, customWords, pageFor, safeWords, withColours, type CustomAsk, type CustomOpeningMade, type CustomPlan } from '@/lib/site/studio/custom'
import { templateBrief } from '@/lib/site/themes/template-rules'
import { THEME_PALETTES, themeDirection } from '@/lib/site/themes/catalog'

const brief = templateBrief('minimalist', 'showcase', 1)
const direction = themeDirection('minimalist', THEME_PALETTES.minimalist[0])
const ask: CustomAsk = { text: 'What the site should bring them: more bookings for fittings\nMust NOT be on it: prices', looks: ['minimalist'], colours: [] }

const IDEAS = [
  {
    name: 'Measured fitting',
    idea: 'The page as a fitting, measured step by step',
    opening: { intent: 'A tape measure line runs under the headline', layout: 'headline left, photo right' },
    words: { headline: 'Made to your measure', lead: 'Rated 4.9 by 500 clients', cta: 'Book a fitting', services_title: 'not an opening word' },
  },
  { name: 'Chalk and cloth', idea: 'Tailor chalk marks across a cloth-coloured page', opening: { intent: 'Chalk strokes over a full photo', layout: 'a full-bleed photo, words over it' }, words: { headline: 'Cut for you' } },
]
const SECTIONS = [
  { label: 'Top', kind: 'header', intent: 'The name and links', parts: ['Business'] },
  { label: 'Hello', kind: 'opening', intent: 'One bold line', parts: ['BusinessPicture'] },
  { label: 'Our story', kind: 'story', intent: 'Who they are', parts: ['Business'] },
  { label: 'What we make', kind: 'services', intent: 'The services', parts: ['Services'] },
  { label: 'Find us', kind: 'visit', intent: 'Address and hours', parts: ['Business'] },
  { label: 'Questions', kind: 'questions', intent: 'Common questions', parts: ['Faqs'] },
  { label: 'Say hello', kind: 'contact', intent: 'The form', parts: ['LeadForm'] },
  { label: 'End', kind: 'footer', intent: 'The year', parts: ['Business'] },
]
const planned = () => ({ ideas: IDEAS, approach: 'personal', sections: SECTIONS, wished: ['questions'] })

const code = (body: string) => '```tsx\nexport default function Section() { return (<section className="p-4">' + body + '</section>) }\n```'
const BODIES: Record<string, string> = {
  Hello: '<Words>{w => <h1>{w.headline}</h1>}</Words><BusinessPicture index={0} />',
  'Our story': '<Business>{b => <p>{b.about}</p>}</Business>',
  'What we make': '<Words>{w => <h2>{w.services_title}</h2>}</Words><Services />',
  Questions: '<Words>{w => <h2>{w.questions_title}</h2>}</Words><Faqs />',
}
/** The AI writes only the sections named; every other reply holds no code. */
const writes = (...labels: string[]) =>
  vi.mocked(chat).mockImplementation(async messages => {
    const l = labels.find(x => String(messages[1].content).includes(`, "${x}": `))
    return l ? code(BODIES[l]) : 'I could not write this one.'
  })
const asked = () => vi.mocked(chat).mock.calls.map(c => String(c[0][1].content).match(/Write section \d+, "([^"]+)"/)?.[1])

let cp: CustomPlan
beforeEach(async () => {
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.mocked(askJson).mockResolvedValueOnce(planned())
  cp = await customPlan(brief, ask)
})

describe('the plan from the wishes', () => {
  it('holds two ideas, each with its own opening, and lets the library give what no wish concerns', () => {
    expect(vi.mocked(askJson).mock.calls[0][1]).toContain('more bookings for fittings')
    expect(cp.concepts.map(c => c.name)).toEqual(['Measured fitting', 'Chalk and cloth'])
    expect(cp.concepts[0].opening).toEqual({ intent: 'A tape measure line runs under the headline', layout: 'headline left, photo right' })
    expect(cp.opening).toBe(1)
    expect(cp.kinds).toEqual(['header', 'opening', 'story', 'services', 'visit', 'questions', 'contact', 'footer'])
    // The questions were wished for, so they are written; the header, map, form and footer may come ready-made.
    expect(cp.library).toEqual([0, 4, 6, 7])
  })

  it('keeps only the opening words of an idea, and none that claims what nobody said', () => {
    expect(cp.concepts[0].words).toEqual({ headline: 'Made to your measure', cta: 'Book a fitting' })
    expect(safeWords({ lead: 'Since 1998', cta2: 'Our work', trade: 'repair' })).toEqual({ cta2: 'Our work', trade: 'repair' })
  })

  it('is refused with fewer than two ideas: no stand-ins', async () => {
    vi.mocked(askJson).mockResolvedValueOnce({ ...planned(), ideas: IDEAS.slice(0, 1) })
    await expect(customPlan(brief, ask)).rejects.toThrow('two ideas')
    vi.mocked(askJson).mockResolvedValueOnce(null)
    await expect(customPlan(brief, ask)).rejects.toThrow('could not be planned')
  })

  it("puts an idea's opening, the wishes and the words rule before every section writer", () => {
    const p = pageFor(cp, cp.concepts[1], ask, 'THE BAR')
    expect(p.sections[1]).toMatchObject({ intent: 'Chalk strokes over a full photo', layout: 'a full-bleed photo, words over it' })
    expect(p.approach).toContain('"Chalk and cloth": Tailor chalk marks')
    expect(p.approach).toContain('Must NOT be on it: prices')
    expect(p.approach).toContain('<Words>')
    expect(p.approach).toContain('THE BAR')
  })
})

describe('the owner colours', () => {
  it('lead the look, made readable; anything else is ignored', () => {
    const d = withColours(direction, ['#ffff00', '#00ff00'])
    expect(d.theme.primary).toMatch(/^#[0-9a-f]{6}$/i)
    expect(d.theme.primary.toLowerCase()).not.toBe('#ffff00')
    expect(d.theme.accent).not.toBe(direction.theme.accent)
    expect(withColours(direction, ['red'])).toBe(direction)
  })
})

describe('the two openings', () => {
  const looks = [
    { direction, look: 'minimalist' },
    { direction: withColours(direction, ['#1d4ed8']), look: 'minimalist' },
  ]

  it('are each a ready-made header and the idea’s own opening, written with the free design’s opening as the bar', async () => {
    writes('Hello')
    const made = await customOpenings(brief, cp, ask, looks, [])
    expect(made.map(o => o.page.order.map(id => o.page.blocks[id].props.label))).toEqual([
      ['A quiet bar with the name', 'Hello'],
      ['A quiet bar with the name', 'Hello'],
    ])
    expect(asked()).toEqual(['Hello', 'Hello'])
    const prompts = vi.mocked(chat).mock.calls.map(c => String(c[0][1].content))
    expect(prompts.some(x => x.includes('A tape measure line runs under the headline') && x.includes('"Measured fitting"'))).toBe(true)
    expect(prompts.some(x => x.includes('Chalk strokes over a full photo') && x.includes('"Chalk and cloth"'))).toBe(true)
    expect(prompts.every(x => x.includes('The free ready-made design opens like this'))).toBe(true)
    expect(made[1].theme.primary).toBe(looks[1].direction.theme.primary)
    expect(made[0].look).toBe('minimalist')
  }, 60_000)

  it('fail when an opening could not be written', async () => {
    writes()
    await expect(customOpenings(brief, cp, ask, looks, [])).rejects.toThrow('could not be written')
  }, 60_000)
})

describe('the rest of the page', () => {
  it('keeps the chosen opening, writes what the wishes concern and takes the rest ready-made', async () => {
    writes('Hello')
    const [first] = await customOpenings(brief, cp, ask, [{ direction, look: 'minimalist' }, { direction, look: 'minimalist' }], ['map'])
    vi.mocked(chat).mockClear()
    writes('Our story', 'What we make', 'Questions')
    const page = await customRest(brief, cp, first as CustomOpeningMade, ask, ['map'])
    const labels = page.order.map(id => page.blocks[id].props.label)
    expect(labels).toEqual([
      'A quiet bar with the name',
      'Hello',
      'Our story',
      'What we make',
      'Where to find us, in ruled lines',
      'Questions',
      'Ways to reach us above a plain form',
      'A footer with the name, a closing line and the sections',
    ])
    expect(page.order[1]).toBe(first.page.order[1])
    expect(asked().sort()).toEqual(['Our story', 'Questions', 'What we make'])
  }, 60_000)
})

describe("Claude's prompt cache", () => {
  /** The AI's section writes; the first one waits for `open` before it answers. */
  const slowFirst = () => {
    let open!: () => void
    const gate = new Promise<void>(r => (open = r))
    const started: string[] = []
    vi.mocked(chat).mockImplementation(async messages => {
      const label = String(messages[1].content).match(/Write section \d+, "([^"]+)"/)?.[1] ?? ''
      started.push(label)
      if (started.length === 1) await gate
      return code(BODIES[label] ?? '<p>x</p>')
    })
    return { started, open }
  }
  const tick = (ms: number) => new Promise(r => setTimeout(r, ms))

  it('gets the first section of the rest alone until its answer is back, so the others read the look’s system text', async () => {
    writes('Hello')
    const [first] = await customOpenings(brief, cp, ask, [{ direction, look: 'minimalist' }, { direction, look: 'minimalist' }], ['map'])
    const { started, open } = slowFirst()
    const rest = customRest(brief, cp, first as CustomOpeningMade, ask, ['map'])
    await tick(300)
    expect(started).toHaveLength(1)
    open()
    await rest
    expect(started.sort()).toEqual(['Our story', 'Questions', 'What we make'])
  }, 60_000)

  it('sends the others once the hold is over, and all together without one, as the store’s own design does', async () => {
    const page = pageFor(cp, cp.concepts[0], ask)
    const ctx = { brief, plan: cp.plan, direction }
    let slow = slowFirst()
    const together = writeSections(ctx, page, [2, 3, 5])
    await tick(100)
    expect(slow.started).toHaveLength(3)
    slow.open()
    await together
    slow = slowFirst()
    const held = writeSections(ctx, page, [2, 3, 5], 50)
    await tick(20)
    expect(slow.started).toHaveLength(1)
    await tick(300)
    expect(slow.started).toHaveLength(3)
    slow.open()
    expect((await held).map(b => b?.props.label)).toEqual(['Our story', 'What we make', 'Questions'])
  }, 60_000)
})

describe('the words', () => {
  it('are written for the idea; the opening words stand and a claim is left out', async () => {
    vi.mocked(askJson).mockResolvedValueOnce({ words: { headline: 'Another', services_title: 'What we make', why1_text: 'Over 20 years of craft', footer_line: 'Cut in town' } })
    const words = await customWords(brief, pageFor(cp, cp.concepts[0], ask), cp.concepts[0], ask)
    expect(words).toEqual({ headline: 'Made to your measure', cta: 'Book a fitting', services_title: 'What we make', footer_line: 'Cut in town' })
    const [system, user] = vi.mocked(askJson).mock.calls.at(-1)!
    expect(system).toContain('footer_line')
    expect(user).toContain('"Measured fitting"')
    expect(user).toContain('more bookings for fittings')
  })
})
