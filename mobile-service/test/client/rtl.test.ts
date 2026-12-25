import { describe, expect, it } from 'vitest'
import { mirrorGradient } from '../../client/src/lib/rtl'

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
