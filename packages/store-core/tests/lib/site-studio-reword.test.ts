// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The words of a designed page written for one business: numbered pieces in, new words out; an answer that would
// change more than words (a new number, an address, a much longer piece) is dropped and the piece keeps its words.

const m = vi.hoisted(() => ({ askJson: vi.fn(), BudgetError: class StudioBudgetError extends Error {} }))
vi.mock('@/lib/site/studio/ai', () => ({
  askJson: m.askJson,
  orNull: () => null,
  StudioBudgetError: m.BudgetError,
}))

import { fitsSlot, rewordPage, type WordSection } from '@/lib/site/studio/reword'

const brief = { storeName: 'Lens & Light', category: 'Wedding photography', summary: 'Candid wedding photos.', audience: 'Couples', voice: 'warm', vocabulary: ['candid'] } as never
const sections: WordSection[] = [
  { id: 'b1', label: 'Our story', words: [{ id: '10', label: 'Heading', value: 'Hello from', after: 'b.name' }, { id: '20', label: 'Link text', value: 'Say hello' }] },
  { id: 'b2', label: 'Footer', words: [{ id: '5', label: 'Text', value: 'Thank you for stopping by.' }, { id: '9', label: 'Small print', value: '©' }] },
]

beforeEach(() => vi.clearAllMocks())

describe('rewordPage', () => {
  it('numbers the page’s words by section, with the value beside them, in the site’s language', async () => {
    m.askJson.mockResolvedValue({ words: {} })
    await rewordPage({ ...(brief as object), language: 'ta' } as never, sections)
    const [system, user] = m.askJson.mock.calls[0]
    expect(system).toContain('every word in Tamil')
    expect(system).toContain('never its look')
    expect(user).toContain('## Our story\n1. (Heading, before {b.name}) "Hello from"\n2. (Link text) "Say hello"')
    expect(user).toContain('## Footer\n3. (Text) "Thank you for stopping by."')
    expect(user).not.toContain('©')
  })

  it('maps the answers back and drops what would change more than words', async () => {
    m.askJson.mockResolvedValue({ words: { 1: 'Meet the team at', 2: 'Since 2009, book us', 3: 'Thank you for stopping by.' } })
    expect(await rewordPage(brief, sections)).toEqual({ b1: { 10: 'Meet the team at' } })
  })

  it('throws when nothing came back, and keeps a budget stop as it is', async () => {
    m.askJson.mockResolvedValue(null)
    await expect(rewordPage(brief, sections)).rejects.toThrow('no words came back')
    m.askJson.mockRejectedValue(new m.BudgetError('out'))
    await expect(rewordPage(brief, sections)).rejects.toBeInstanceOf(m.BudgetError)
  })

  it('asks nothing for a page without words', async () => {
    expect(await rewordPage(brief, [{ id: 'b9', label: 'Logo', words: [{ id: '1', label: 'Text', value: '/' }] }])).toEqual({})
    expect(m.askJson).not.toHaveBeenCalled()
  })
})

describe('fitsSlot', () => {
  it('takes words of about the same length, with no new number or address', () => {
    expect(fitsSlot('Call now', 'Ring us today', true)).toBe(true)
    expect(fitsSlot('Call now', 'Call us on 98400 12345', true)).toBe(false)
    expect(fitsSlot('Write to us', 'Mail hello@example.com', true)).toBe(false)
    expect(fitsSlot('Our story', 'x'.repeat(60), true)).toBe(false)
    expect(fitsSlot('Our story', 'எங்கள் கதை, எங்கள் பயணம்', false)).toBe(true)
    expect(fitsSlot('Open 7 days', 'Open all 7 days', true)).toBe(true)
  })
})
