import { describe, expect, it } from 'vitest'
import { piecesAsked, stateOf } from '@/lib/enquiries/quote'

describe('a quotation from an enquiry', () => {
  it('reads how many the buyer asks for', () => {
    for (const [said, n] of [
      ['50', 50],
      ['1,000 Piece', 1000],
      ['10-20 Nos', 10],
      ['2.5 Kg', 2.5],
      ['Need 25 pcs', 25],
      ['a few', 1],
      ['0', 1],
      ['98765432109', 1],
      ['', 1],
      [null, 1],
    ] as const)
      expect(piecesAsked(said), String(said)).toBe(n)
  })

  it('names the state as GST does, from the state or else from the PIN code', () => {
    expect(stateOf('tamil nadu', null)).toBe('Tamil Nadu')
    expect(stateOf('Orissa', null)).toBe('Odisha')
    expect(stateOf('Jammu & Kashmir', null)).toBe('Jammu And Kashmir')
    expect(stateOf(null, '641001')).toBe('Tamil Nadu')
    expect(stateOf('T.N.', '641001')).toBe('Tamil Nadu')
    expect(stateOf('Somewhere', null)).toBe('Somewhere')
    expect(stateOf(null, null)).toBeNull()
  })
})
