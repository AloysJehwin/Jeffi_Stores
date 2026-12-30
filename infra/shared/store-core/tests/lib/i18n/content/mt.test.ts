import { describe, it, expect, vi, beforeEach } from 'vitest'

const aiTranslate = vi.fn()
vi.mock('@/lib/shared/ai-client', () => ({ aiTranslate: (...a: unknown[]) => aiTranslate(...a) }))

import { chunkSegments, cutSegments, joinSegments, translateFree } from '@/lib/i18n/content/mt'

beforeEach(() => {
  aiTranslate.mockReset()
  aiTranslate.mockImplementation(async (r: { segments: string[] }) => ({ translations: r.segments.map(() => 'हथौड़ा'), model: 'indictrans2' }))
})

describe('cutSegments', () => {
  it('keeps markup out of what the model reads, and puts it back', () => {
    const segments: string[] = []
    const pieces = cutSegments('<p>Claw &amp; hammer</p>\n<ul><li> Steel </li><li>500</li></ul>', 'html', segments)
    expect(segments).toEqual(['Claw & hammer', 'Steel'])
    expect(joinSegments(pieces, 'html', ['A & B', 'S'])).toBe('<p>A &amp; B</p>\n<ul><li> S </li><li>500</li></ul>')
  })

  it('keeps line breaks of plain text', () => {
    const segments: string[] = []
    const pieces = cutSegments('One\n\nTwo', 'lines', segments)
    expect(joinSegments(pieces, 'lines', ['A', 'B\nC'])).toBe('A\n\nB C')
  })
})

describe('chunkSegments', () => {
  it('splits by count and by size', () => {
    expect(chunkSegments(Array(65).fill('a')).map(c => c.length)).toEqual([64, 1])
    expect(chunkSegments(['a'.repeat(4000), 'b'.repeat(4000), 'c']).map(c => c.length)).toEqual([1, 2])
    expect(chunkSegments([])).toEqual([])
  })
})

describe('translateFree', () => {
  it('sends only the glossary terms in the batch, charges nothing and rejects another script', async () => {
    const items = [{ key: 't0', text: 'Jeffi hammer', kind: 'short' as const }]
    const out = await translateFree({ source: 'en', locale: 'hi', items, glossary: ['Jeffi', 'Bosch'] })
    expect(aiTranslate).toHaveBeenCalledWith({ source: 'en', target: 'hi', segments: ['Jeffi hammer'], keep: ['Jeffi'] })
    expect(out).toMatchObject({ values: { t0: 'हथौड़ा' }, rejected: [], model: 'mt/indictrans2', chargedInr: 0 })

    const wrong = await translateFree({ source: 'en', locale: 'ta', items, glossary: [] })
    expect(wrong).toMatchObject({ values: {}, rejected: ['t0'] })
  })
})
