import { describe, expect, it } from 'vitest'
import { isolateLtr, joinsLetters, mirrorGradient, ownDirection, mirrorOffset, swipeStep, tapStep, towardsEnd, turnsInRtl, typesLtr } from '../../client/src/lib/rtl'

describe('gradients in a right-to-left layout', () => {
  it('turns sideways gradients and leaves the rest', () => {
    expect(mirrorGradient('r', true)).toBe('l')
    expect(mirrorGradient('l', true)).toBe('r')
    expect(mirrorGradient('b', true)).toBe('b')
    expect(mirrorGradient('br', true)).toBe('br')
  })

  it('changes nothing left to right', () => {
    for (const d of ['r', 'l', 'b', 't', 'br']) expect(mirrorGradient(d, false)).toBe(d)
  })
})

describe('scrollers, fingers and arrows in a right-to-left layout', () => {
  it('counts a scroller from its first item on both sides', () => {
    expect(mirrorOffset(0, 900, true)).toBe(900)
    expect(mirrorOffset(900, 900, true)).toBe(0)
    expect(mirrorOffset(300, 900, true)).toBe(600)
    expect(mirrorOffset(300, 900, false)).toBe(300)
    expect(mirrorOffset(mirrorOffset(250, 900, true), 900, true)).toBe(250)
    expect(mirrorOffset(0, -2, true)).toBe(0)
  })

  it('takes a swipe towards the start as next', () => {
    expect(swipeStep(-80, false)).toBe(1)
    expect(swipeStep(80, false)).toBe(-1)
    expect(swipeStep(80, true)).toBe(1)
    expect(swipeStep(-80, true)).toBe(-1)
  })

  it('puts the previous-story zone where the line starts', () => {
    expect(tapStep(50, 400, 0.3, false)).toBe(-1)
    expect(tapStep(350, 400, 0.3, false)).toBe(1)
    expect(tapStep(350, 400, 0.3, true)).toBe(-1)
    expect(tapStep(50, 400, 0.3, true)).toBe(1)
  })

  it('turns a move towards the end', () => {
    expect(towardsEnd(12, true)).toBe(-12)
    expect(towardsEnd(12, false)).toBe(12)
  })

  it('turns only arrows that mean forward and back', () => {
    for (const name of ['ChevronRight', 'ChevronLeft', 'ArrowLeft', 'ArrowRight', 'Send', 'SendHorizontal', 'LogIn', 'LogOut', 'Undo2']) expect(turnsInRtl(name)).toBe(true)
    for (const name of ['ChevronUp', 'ChevronDown', 'ArrowUp', 'TrendingUp', 'RefreshCw', 'RotateCcw', 'Play', 'ExternalLink', 'ArrowLeftRight']) expect(turnsInRtl(name)).toBe(false)
  })
})

describe('values that stay left to right', () => {
  it('isolates them in right-to-left text only', () => {
    expect(isolateLtr('€1,504.50', true)).toBe('\u2066€1,504.50\u2069')
    expect(isolateLtr('+49 151 2345678', true)).toBe('\u2066+49 151 2345678\u2069')
    expect(isolateLtr('€1,504.50', false)).toBe('€1,504.50')
    expect(isolateLtr('#ORD-1042', false)).toBe('#ORD-1042')
  })

  it('leaves empty values empty and never isolates twice', () => {
    expect(isolateLtr(null, true)).toBe('')
    expect(isolateLtr('', true)).toBe('')
    expect(isolateLtr(isolateLtr('SAVE10', true), true)).toBe('\u2066SAVE10\u2069')
    expect(isolateLtr(1042, true)).toBe('\u20661042\u2069')
  })

  it('types numbers, phones and addresses left to right', () => {
    for (const k of ['number-pad', 'decimal-pad', 'numeric', 'phone-pad', 'email-address', 'url']) expect(typesLtr(k)).toBe(true)
    for (const k of [undefined, 'default', 'web-search']) expect(typesLtr(k)).toBe(false)
  })
})

describe('scripts whose letters join', () => {
  it('drops letter spacing for Arabic only', () => {
    expect(joinsLetters('ar')).toBe(true)
    expect(joinsLetters('ar-SA')).toBe(true)
    for (const l of ['en', 'hi', 'ta', 'de', 'id']) expect(joinsLetters(l)).toBe(false)
  })
})

describe('language names in the picker', () => {
  it('keeps a name in its own direction when it differs from the layout', () => {
    expect(ownDirection('العربية', 'rtl', false)).toBe('\u2067العربية\u2069')
    expect(ownDirection('English', 'ltr', true)).toBe('\u2066English\u2069')
  })

  it('leaves names that read the layout\'s way as they are', () => {
    expect(ownDirection('English', 'ltr', false)).toBe('English')
    expect(ownDirection('தமிழ்', 'ltr', false)).toBe('தமிழ்')
    expect(ownDirection('العربية', 'rtl', true)).toBe('العربية')
  })
})
