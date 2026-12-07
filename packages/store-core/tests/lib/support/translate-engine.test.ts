import { describe, it, expect } from 'vitest'
import { chooseEngine } from '@/lib/support/translate-engine'

const all = { free: true, translit: true }
const noFree = { free: false, translit: false }

describe('chooseEngine', () => {
  it('skips what the reader already reads', () => {
    expect(chooseEngine('Where is my order', 'en', all)).toBe('skip')
    expect(chooseEngine('வணக்கம்', 'ta', all)).toBe('skip')
    expect(chooseEngine('👍', 'en', all)).toBe('skip')
  })

  it('uses the free engine for native script and plain English', () => {
    expect(chooseEngine('வணக்கம்', 'en', all)).toBe('free')
    expect(chooseEngine('Where is my order', 'ta', all)).toBe('free')
  })

  it('sends romanised text through transliteration when both free steps are up, else to the AI', () => {
    expect(chooseEngine('mera order kab aayega', 'en', all)).toBe('translit')
    expect(chooseEngine('mera order kab aayega', 'en', { free: true, translit: false })).toBe('ai')
    expect(chooseEngine('mera order kab aayega', 'en', { free: false, translit: true })).toBe('ai')
  })

  it('sends mixed text to the AI', () => {
    expect(chooseEngine('என் order number எங்கே', 'en', all)).toBe('ai')
    expect(chooseEngine('please send the order details kya hai', 'ta', all)).toBe('ai')
  })

  it('falls back to the AI when the free engine is down', () => {
    expect(chooseEngine('வணக்கம்', 'en', noFree)).toBe('ai')
    expect(chooseEngine('Where is my order', 'hi', noFree)).toBe('ai')
    expect(chooseEngine('Where is my order', 'en', noFree)).toBe('skip')
  })
})
