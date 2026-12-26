import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { arrowStep, forward, fromStart, scrolled } from '@/lib/shared/reading-direction'

const el = (direction: string, box: object = {}) => ({ direction, ...box }) as unknown as HTMLElement
const ltr = el('ltr')
const rtl = el('rtl')

beforeEach(() => {
  vi.stubGlobal('getComputedStyle', (e: unknown) => e)
})
afterEach(() => vi.unstubAllGlobals())

describe('reading direction', () => {
  it('moves on to the right, or to the left in right-to-left text', () => {
    expect([forward(ltr), forward(rtl)]).toEqual([1, -1])
  })

  it('reads the arrow keys by where the next thing lies', () => {
    expect(['ArrowRight', 'ArrowLeft', 'Enter'].map(k => arrowStep(k, ltr))).toEqual([1, -1, 0])
    expect(['ArrowRight', 'ArrowLeft', 'Enter'].map(k => arrowStep(k, rtl))).toEqual([-1, 1, 0])
  })

  it('counts scrolling and places from the edge the text starts at', () => {
    expect([scrolled(el('ltr', { scrollLeft: 240 })), scrolled(el('rtl', { scrollLeft: -240 }))]).toEqual([240, 240])
    // 300px track, 100px items: the second one starts 100px in, on either side.
    expect(fromStart(el('ltr', { clientWidth: 300 }), el('ltr', { offsetLeft: 100, offsetWidth: 100 }))).toBe(100)
    expect(fromStart(el('rtl', { clientWidth: 300 }), el('rtl', { offsetLeft: 100, offsetWidth: 100 }))).toBe(100)
    // Past the left edge of a right-to-left track.
    expect(fromStart(el('rtl', { clientWidth: 300 }), el('rtl', { offsetLeft: -200, offsetWidth: 100 }))).toBe(400)
  })
})
