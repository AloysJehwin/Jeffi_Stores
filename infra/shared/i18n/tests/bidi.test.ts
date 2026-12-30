import { describe, it, expect } from 'vitest'
import { ltrText, ownWayText } from '../src'

describe('values inside right-to-left text', () => {
  it('keep their own direction in Arabic', () => {
    expect(ltrText('+49 1512 3456789', 'ar')).toBe('\u2066+49 1512 3456789\u2069')
    expect(ownWayText('12 Musterstraße, 10115 Berlin', 'ar')).toBe('\u206812 Musterstraße, 10115 Berlin\u2069')
    expect(ltrText('', 'ar')).toBe('')
  })

  it('stay as they are in every other language', () => {
    for (const locale of ['en', 'hi', 'de']) expect([ltrText('+49', locale), ownWayText('12 High St', locale)]).toEqual(['+49', '12 High St'])
  })
})
