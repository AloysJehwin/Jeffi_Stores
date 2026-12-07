import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => {
  class AiTranslateUnavailable extends Error {}
  return { aiChat: vi.fn(), aiTranslate: vi.fn(), aiTransliterate: vi.fn(), AiTranslateUnavailable }
})
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: m.aiChat, aiTranslate: m.aiTranslate, aiTransliterate: m.aiTransliterate, AiTranslateUnavailable: m.AiTranslateUnavailable }))

let sourceHint: typeof import('@/lib/support/inbox-translate').sourceHint
let translateInbox: typeof import('@/lib/support/inbox-translate').translateInbox
let translateReply: typeof import('@/lib/support/inbox-translate').translateReply

const free = (map: Record<string, string>) => m.aiTranslate.mockImplementation(async (r: any) => ({ translations: r.segments.map((s: string) => map[s] ?? `t:${s}`), model: 'indictrans2' }))
const ai = (reply: unknown) => m.aiChat.mockResolvedValue({ content: JSON.stringify(reply) })

beforeEach(async () => {
  // A fresh module each time: it remembers for a minute that a free step was down.
  vi.resetModules()
  ;({ sourceHint, translateInbox, translateReply } = await import('@/lib/support/inbox-translate'))
  vi.resetAllMocks()
  vi.useRealTimers()
})

describe('sourceHint', () => {
  it('tells the AI what the text is written in', () => {
    expect(sourceHint({ kind: 'romanised', lang: 'ta' })).toBe('Tamil written in English letters')
    expect(sourceHint({ kind: 'mixed', lang: 'hi' })).toBe('Hindi mixed with English')
    expect(sourceHint({ kind: 'native', lang: 'ta' })).toBe('Tamil')
  })
})

describe('translateInbox', () => {
  it('skips what the reader reads and calls no engine', async () => {
    const r = await translateInbox([{ id: 'a', text: 'Where is my order' }, { id: 'b', text: '👍' }], 'en')
    expect(r).toEqual({ translations: {}, skipped: ['a', 'b'], failed: [], walletEmpty: false })
    expect(m.aiTranslate).not.toHaveBeenCalled()
    expect(m.aiChat).not.toHaveBeenCalled()
  })

  it('translates native script and English with the free engine, one call per source language', async () => {
    free({ 'வணக்கம்': 'Hello', 'ధన్యవాదాలు': 'Thanks' })
    const r = await translateInbox([{ id: 'a', text: 'வணக்கம்' }, { id: 'b', text: 'ధన్యవాదాలు' }, { id: 'c', text: 'வணக்கம்' }], 'en')
    expect(r.translations).toEqual({ a: 'Hello', b: 'Thanks', c: 'Hello' })
    expect(m.aiTranslate).toHaveBeenCalledTimes(2)
    expect(m.aiTranslate).toHaveBeenCalledWith({ source: 'ta', target: 'en', segments: ['வணக்கம்', 'வணக்கம்'] })
    expect(m.aiChat).not.toHaveBeenCalled()
  })

  it('converts romanised text to native script first, then translates it free', async () => {
    m.aiTransliterate.mockResolvedValue({ transliterations: ['எப்போது வரும்'], model: 'indicxlit' })
    free({ 'எப்போது வரும்': 'When will it come' })
    const r = await translateInbox([{ id: 'a', text: 'eppo varum enna' }], 'en')
    expect(m.aiTransliterate).toHaveBeenCalledWith({ lang: 'ta', segments: ['eppo varum enna'] })
    expect(m.aiTranslate).toHaveBeenCalledWith({ source: 'ta', target: 'en', segments: ['எப்போது வரும்'] })
    expect(r.translations).toEqual({ a: 'When will it come' })
    expect(m.aiChat).not.toHaveBeenCalled()
  })

  it('sends romanised text to the AI when transliteration is not deployed, and does not retry it for a minute', async () => {
    m.aiTransliterate.mockRejectedValue(new m.AiTranslateUnavailable('HTTP 503'))
    ai({ 0: 'When will it come' })
    const first = await translateInbox([{ id: 'a', text: 'eppo varum enna' }], 'en')
    expect(first.translations).toEqual({ a: 'When will it come' })
    expect(JSON.parse(m.aiChat.mock.calls[0][0].messages[1].content)).toEqual({ 0: { from: 'Tamil written in English letters', text: 'eppo varum enna' } })
    expect(m.aiChat.mock.calls[0][0].feature).toBe('support_translate')
    await translateInbox([{ id: 'b', text: 'eppo varum enna' }], 'en')
    expect(m.aiTransliterate).toHaveBeenCalledTimes(1)
  })

  it('sends mixed text to the AI', async () => {
    ai({ 0: 'Where is my order number' })
    const r = await translateInbox([{ id: 'a', text: 'என் order number எங்கே' }], 'en')
    expect(r.translations).toEqual({ a: 'Where is my order number' })
    expect(m.aiTranslate).not.toHaveBeenCalled()
  })

  it('falls back to the AI when the free engine is down', async () => {
    m.aiTranslate.mockRejectedValue(new m.AiTranslateUnavailable('down'))
    ai({ 0: 'Hello' })
    const r = await translateInbox([{ id: 'a', text: 'வணக்கம்' }], 'en')
    expect(r.translations).toEqual({ a: 'Hello' })
    expect(r.failed).toEqual([])
  })

  it('reports an empty AI wallet, fails the rest quietly and never throws', async () => {
    const wallet = Object.assign(new Error('Insufficient balance'), { name: 'AiWalletError' })
    m.aiChat.mockRejectedValue(wallet)
    const items = Array.from({ length: 25 }, (_, i) => ({ id: `m${i}`, text: 'என் order number எங்கே' }))
    const r = await translateInbox(items, 'en')
    expect(r.walletEmpty).toBe(true)
    expect(r.translations).toEqual({})
    expect(r.failed).toHaveLength(25)
    // The second batch is not even tried.
    expect(m.aiChat).toHaveBeenCalledTimes(1)
  })

  it('marks a value the AI left out as failed, and an unrelated failure as failed without the wallet flag', async () => {
    ai({ 0: 'One' })
    const r = await translateInbox([{ id: 'a', text: 'என் order number எங்கே' }, { id: 'b', text: 'என் order number எங்கே' }], 'en')
    expect(r.translations).toEqual({ a: 'One' })
    expect(r.failed).toEqual(['b'])
    m.aiChat.mockRejectedValue(new Error('boom'))
    const again = await translateInbox([{ id: 'c', text: 'என் order number எங்கே' }], 'en')
    expect(again).toMatchObject({ failed: ['c'], walletEmpty: false })
  })
})

describe('translateReply', () => {
  it('translates an English reply for a Tamil customer with the free engine', async () => {
    free({ 'It arrives tomorrow': 'நாளை வரும்' })
    expect(await translateReply('It arrives tomorrow', 'ta')).toEqual({ text: 'நாளை வரும்', same: false, walletEmpty: false })
  })

  it('says same when the reply is already in the customer language', async () => {
    expect(await translateReply('It arrives tomorrow', 'en')).toEqual({ text: null, same: true, walletEmpty: false })
  })
})
