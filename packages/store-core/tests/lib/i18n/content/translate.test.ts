import { describe, it, expect, vi, beforeEach } from 'vitest'

const aiChat = vi.fn()
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: (...a: unknown[]) => aiChat(...a), chatPriceInr: async () => 0.12 }))

import { acceptTranslation, batchItems, parseReply, replyTokens, systemPrompt, translateBatch } from '@/lib/i18n/content/translate'

beforeEach(() => aiChat.mockReset())

describe('batchItems', () => {
  it('fills batches up to the character budget', () => {
    const items = [{ text: 'aaaa' }, { text: 'bbbb' }, { text: 'cc' }]
    expect(batchItems(items, 8).map(b => b.length)).toEqual([2, 1])
  })

  it('caps the item count', () => {
    expect(batchItems([{ text: 'a' }, { text: 'b' }, { text: 'c' }], 100, 2).map(b => b.length)).toEqual([2, 1])
  })

  it('keeps a default batch small enough for its reply to fit', () => {
    const items = Array.from({ length: 5 }, () => ({ text: 'x'.repeat(1000) }))
    expect(batchItems(items).map(b => b.length)).toEqual([2, 2, 1])
    expect(replyTokens(2000)).toBeGreaterThanOrEqual(2000 * 3)
  })

  it('caps the reply budget', () => {
    expect(replyTokens(100)).toBe(650)
    expect(replyTokens(100000)).toBe(16000)
  })

  it('sends an oversized item on its own', () => {
    expect(batchItems([{ text: 'x'.repeat(50) }, { text: 'y' }], 10).map(b => b.length)).toEqual([1, 1])
  })
})

describe('systemPrompt', () => {
  const base = { locale: 'hi' as const, context: 'A product.', glossary: ['Bosch'], html: false }

  it('names the language, keeps brands, units and numbers', () => {
    const p = systemPrompt({ ...base, policy: 'translate' })
    expect(p).toContain('Hindi')
    expect(p).toContain('Bosch')
    expect(p).toMatch(/Latin digits/)
    expect(p).toMatch(/units of measure/)
    expect(p).not.toMatch(/HTML/)
  })

  it('asks for the script only when transliterating', () => {
    expect(systemPrompt({ ...base, policy: 'transliterate' })).toMatch(/Do not translate its meaning/)
  })

  it('protects tags for html values', () => {
    expect(systemPrompt({ ...base, policy: 'translate', html: true })).toMatch(/keep every tag/)
  })

  it('keeps the line count of list values', () => {
    expect(systemPrompt({ ...base, policy: 'translate', lines: true })).toMatch(/same number of lines/)
    expect(systemPrompt({ ...base, policy: 'translate' })).not.toMatch(/same number of lines/)
  })
})

describe('acceptTranslation', () => {
  it('accepts text that carries every source number', () => {
    expect(acceptTranslation('Drill 13 mm, 650 W', 'short', 'ड्रिल 13 mm, 650 W')).toBe(true)
  })

  it('rejects a reply that lost or changed a number', () => {
    expect(acceptTranslation('Drill 13 mm', 'short', 'ड्रिल mm')).toBe(false)
    expect(acceptTranslation('Drill 13 mm', 'short', 'ड्रिल १३ mm')).toBe(false)
  })

  it('rejects empty, non-string and runaway replies', () => {
    expect(acceptTranslation('Hammer', 'short', '  ')).toBe(false)
    expect(acceptTranslation('Hammer', 'short', 42)).toBe(false)
    expect(acceptTranslation('Hammer', 'short', 'x'.repeat(200))).toBe(false)
  })

  it('needs the same tags for html', () => {
    expect(acceptTranslation('<p>Strong <b>steel</b></p>', 'html', '<p>मज़बूत <b>स्टील</b></p>')).toBe(true)
    expect(acceptTranslation('<p>Strong <b>steel</b></p>', 'html', '<p>मज़बूत स्टील</p>')).toBe(false)
  })

  it('needs one line per item for lists', () => {
    expect(acceptTranslation('Strong\nLight', 'lines', 'मज़बूत\nहल्का')).toBe(true)
    expect(acceptTranslation('Strong\nLight', 'lines', 'मज़बूत और हल्का')).toBe(false)
  })
})

describe('parseReply', () => {
  it('reads the JSON object out of the reply', () => {
    expect(parseReply('Sure:\n{"t0": "हथौड़ा"}')).toEqual({ t0: 'हथौड़ा' })
  })

  it('throws when there is no object', () => {
    expect(() => parseReply('no json')).toThrow()
    expect(() => parseReply('[1]')).toThrow()
  })
})

describe('translateBatch', () => {
  it('bills the store, keeps good values and lists rejected keys', async () => {
    aiChat.mockResolvedValue({ content: '{"t0":"हथौड़ा 500 g","t1":"कुछ"}', provider: 'azure', model: 'gpt' })
    const out = await translateBatch({
      locale: 'hi',
      policy: 'translate',
      context: 'A product.',
      glossary: [],
      cacheNamespace: 'tenant-1',
      items: [
        { key: 't0', text: 'Hammer 500 g', kind: 'short' },
        { key: 't1', text: 'Pack of 12', kind: 'short' },
      ],
    })
    expect(out).toEqual({ values: { t0: 'हथौड़ा 500 g' }, rejected: ['t1'], model: 'azure/gpt', chargedInr: 0.12 })
    expect(aiChat).toHaveBeenCalledWith(expect.objectContaining({ feature: 'content_translation', cacheNamespace: 'tenant-1', jsonMode: true }))
    const user = aiChat.mock.calls[0][0].messages[1].content
    expect(JSON.parse(user)).toEqual({ t0: 'Hammer 500 g', t1: 'Pack of 12' })
  })
})

describe('translateBatch with a cut-off reply', () => {
  const base = { locale: 'hi' as const, policy: 'translate' as const, context: 'A product.', glossary: [], cacheNamespace: 'tenant-1' }
  const items = [
    { key: 't0', text: 'Hammer', kind: 'short' as const },
    { key: 't1', text: 'Spanner', kind: 'short' as const },
    { key: 't2', text: 'Drill', kind: 'short' as const },
  ]
  const cut = { content: '{"t0":"हथौड़ा","t1":"स्पै', stopReason: 'max_tokens', provider: 'anthropic', model: 'haiku' }

  it('asks again in halves and bills every call', async () => {
    aiChat
      .mockResolvedValueOnce(cut)
      .mockResolvedValueOnce({ content: '{"t0":"हथौड़ा","t1":"स्पैनर"}', stopReason: 'end_turn', provider: 'anthropic', model: 'haiku' })
      .mockResolvedValueOnce({ content: '{"t2":"ड्रिल"}', stopReason: 'end_turn', provider: 'anthropic', model: 'haiku' })
    const out = await translateBatch({ ...base, items })
    expect(out.values).toEqual({ t0: 'हथौड़ा', t1: 'स्पैनर', t2: 'ड्रिल' })
    expect(out.unread).toBeUndefined()
    expect(out.chargedInr).toBeCloseTo(0.36)
    expect(aiChat.mock.calls.map(c => Object.keys(JSON.parse(c[0].messages[1].content)))).toEqual([['t0', 't1', 't2'], ['t0', 't1'], ['t2']])
  })

  it('lists the keys still unread and keeps the rest', async () => {
    aiChat
      .mockResolvedValueOnce(cut)
      .mockResolvedValueOnce(cut)
      .mockResolvedValueOnce({ content: '{"t0":"हथौड़ा"}', stopReason: 'end_turn', provider: 'anthropic', model: 'haiku' })
      .mockResolvedValueOnce({ content: 'no json', stopReason: 'end_turn', provider: 'anthropic', model: 'haiku' })
      .mockResolvedValueOnce({ content: '{"t2":"ड्रिल"}', stopReason: 'end_turn', provider: 'anthropic', model: 'haiku' })
    const out = await translateBatch({ ...base, items })
    expect(out.values).toEqual({ t0: 'हथौड़ा', t2: 'ड्रिल' })
    expect(out.unread).toEqual(['t1'])
  })

  it('throws for a single item cut off', async () => {
    aiChat.mockResolvedValueOnce(cut)
    await expect(translateBatch({ ...base, items: items.slice(0, 1) })).rejects.toThrow('reply cut off at the token limit')
  })
})
