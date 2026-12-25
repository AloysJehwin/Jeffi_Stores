import { describe, expect, it } from 'vitest'
import { mirrorGradient, mirrorOffset, swipeStep, tapStep, towardsEnd, turnsInRtl } from '../../client/src/lib/rtl'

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
