import { describe, it, expect, vi, beforeEach } from 'vitest'

const { aiChat, planGate, reader, queryOne } = vi.hoisted(() => ({
  aiChat: vi.fn(),
  planGate: vi.fn(),
  reader: { locale: 'en' },
  queryOne: vi.fn(),
}))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat }))
vi.mock('@/lib/shared/db', () => ({ queryOne }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: planGate }))
// English catalogs as everywhere, with the request's language under the test's control.
vi.mock('next-intl/server', async () => ({ ...(await import('../../helpers/next-intl')).server, getLocale: async () => reader.locale }))

import { storefrontAiField, storefrontAiGate, clipField, cartPromptLines } from '@/lib/shared/storefront-ai'

const sentPrompt = () => aiChat.mock.calls[0][0].messages[0].content as string

describe('storefront AI lines', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    reader.locale = 'en'
  })

  it('keeps a line by prompt and language, and answers the next ask from the store', async () => {
    reader.locale = 'hi'
    queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
    aiChat.mockResolvedValue({ content: '{"pitch":"एक मज़बूत ड्रिल"}' })
    expect(await (await storefrontAiField('Pitch: Drill', 'pitch', 'storefront_pitch', { keep: true })).json()).toEqual({ pitch: 'एक मज़बूत ड्रिल' })
    const [[read, readArgs], [write, writeArgs]] = queryOne.mock.calls
    expect(read).toMatch(/FROM ai_lines WHERE feature = \$1 AND prompt_hash = \$2/)
    expect(write).toMatch(/INSERT INTO ai_lines .* ON CONFLICT \(feature, prompt_hash\) DO NOTHING/)
    expect(writeArgs).toEqual(['storefront_pitch', readArgs[1], 'एक मज़बूत ड्रिल'])
    expect(readArgs[1]).toMatch(/^[0-9a-f]{64}$/)

    aiChat.mockClear()
    queryOne.mockResolvedValueOnce({ line: 'एक मज़बूत ड्रिल' })
    expect(await (await storefrontAiField('Pitch: Drill', 'pitch', 'storefront_pitch', { keep: true })).json()).toEqual({ pitch: 'एक मज़बूत ड्रिल' })
    expect(aiChat).not.toHaveBeenCalled()
    expect(queryOne.mock.calls[2][1][1]).toBe(readArgs[1])
  })

  it('keeps each language apart, and still answers when the store cannot keep', async () => {
    queryOne.mockRejectedValue(new Error('relation "ai_lines" does not exist'))
    aiChat.mockResolvedValue({ content: '{"pitch":"A sturdy drill."}' })
    expect(await (await storefrontAiField('Pitch: Drill', 'pitch', 'storefront_pitch', { keep: true })).json()).toEqual({ pitch: 'A sturdy drill.' })
    reader.locale = 'ta'
    await storefrontAiField('Pitch: Drill', 'pitch', 'storefront_pitch', { keep: true })
    const keys = queryOne.mock.calls.filter(([sql]) => /^SELECT/.test(sql)).map(([, args]) => args[1])
    expect(new Set(keys).size).toBe(2)
    queryOne.mockReset()
  })

  it('never stores a line that is not kept', async () => {
    aiChat.mockResolvedValue({ content: '{"text":"Your cart"}' })
    await storefrontAiField('Describe the cart.', 'text', 'storefront_cart_insight')
    expect(queryOne).not.toHaveBeenCalled()
  })

  it('asks for the line in the shopper language', async () => {
    reader.locale = 'hi'
    aiChat.mockResolvedValue({ content: '{"text":"आप औज़ार खरीद रहे हैं"}' })
    const res = await storefrontAiField('Describe the cart.', 'text', 'storefront_cart_insight')
    expect(sentPrompt()).toMatch(/^Describe the cart\.\n\nWrite the text in Hindi, in Hindi script/)
    expect(await res.json()).toEqual({ text: 'आप औज़ार खरीद रहे हैं' })
  })

  it('leaves an English prompt as written', async () => {
    aiChat.mockResolvedValue({ content: '{"text":"Tools for a workshop"}' })
    await storefrontAiField('Describe the cart.', 'text', 'storefront_cart_insight')
    expect(sentPrompt()).toBe('Describe the cart.')
  })

  it('words its failures from the catalog', async () => {
    aiChat.mockResolvedValueOnce({ content: 'not json' })
    const bad = await storefrontAiField('p', 'text', 'f')
    expect(bad.status).toBe(502)
    expect((await bad.json()).error).toBe("AI couldn't come up with an answer. Please try again.")

    aiChat.mockRejectedValueOnce(new Error('gateway down'))
    const down = await storefrontAiField('p', 'text', 'f')
    expect(down.status).toBe(503)
    expect((await down.json()).error).toBe('AI is unavailable right now. Please try again later.')
  })

  it('refuses a store whose plan has no AI, in words', async () => {
    planGate.mockResolvedValue({ allowed: false, upgradeRequired: true })
    const res = await storefrontAiGate()
    expect(res?.status).toBe(403)
    expect(await res!.json()).toEqual({ error: "AI is not included in this store's plan", upgradeRequired: true })
  })
})

describe('shopper input bounds (the prompt is billed to the store)', () => {
  it('clips text, collapses whitespace and drops non-text', () => {
    expect(clipField('  a\n\n b  ')).toBe('a b')
    expect(clipField('x'.repeat(5000))).toHaveLength(120)
    expect(clipField('x'.repeat(500), 60)).toHaveLength(60)
    expect(clipField({ toString: () => 'x' })).toBe('')
    expect(clipField(7)).toBe('7')
  })

  it('turns at most 12 cart lines into bounded prompt lines', () => {
    const cart = Array.from({ length: 50 }, (_, i) => ({ name: `Item ${i} ${'z'.repeat(1000)}`, brand: 'b'.repeat(500), category: 'Tools', qty: '9'.repeat(400) }))
    const lines = cartPromptLines(cart).split('\n')
    expect(lines).toHaveLength(12)
    expect(lines[0]).toMatch(/^- 99x Item 0 z+ \(b{60}, Tools\)$/)
    expect(lines.every(l => l.length < 260)).toBe(true)
  })

  it('drops lines without a name and reads anything else as no cart', () => {
    expect(cartPromptLines([{ name: '' }, null, 'x', { name: 'Drill', qty: 2 }])).toBe('- 2x Drill')
    expect(cartPromptLines({ name: 'Drill' })).toBe('')
    expect(cartPromptLines([{ name: '  ' }])).toBe('')
  })
})
