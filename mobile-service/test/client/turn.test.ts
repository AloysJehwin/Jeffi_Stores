import { describe, expect, it } from 'vitest'
import { flagsFor, turnFor } from '../../client/src/i18n/turn'

describe('turning the layout for a reading direction', () => {
  it('does nothing when the layout already reads that way', () => {
    expect(turnFor('ltr', 'ltr', null, true)).toEqual({ action: 'none', clearTried: false })
    expect(turnFor('rtl', 'rtl', null, true)).toEqual({ action: 'none', clearTried: false })
  })

  it('reloads from the language screen and waits for the next start otherwise', () => {
    expect(turnFor('rtl', 'ltr', null, true).action).toBe('reload')
    expect(turnFor('rtl', 'ltr', null, false).action).toBe('set')
    expect(turnFor('ltr', 'rtl', null, true).action).toBe('reload')
  })

  it('never tries a second reload for a direction the phone refused', () => {
    expect(turnFor('rtl', 'ltr', 'rtl', true)).toEqual({ action: 'none', clearTried: false })
    expect(turnFor('rtl', 'ltr', 'rtl', false).action).toBe('none')
  })

  it('forgets the try once the wanted direction changes or has taken', () => {
    expect(turnFor('ltr', 'ltr', 'rtl', true)).toEqual({ action: 'none', clearTried: true })
    expect(turnFor('rtl', 'rtl', 'rtl', false)).toEqual({ action: 'none', clearTried: true })
    expect(turnFor('ltr', 'rtl', 'rtl', true)).toEqual({ action: 'reload', clearTried: true })
  })

  it('keeps an app read in English left to right on a phone set to Arabic', () => {
    expect(turnFor('ltr', 'rtl', null, false).action).toBe('set')
    expect(flagsFor('ltr')).toEqual({ allowRTL: false, forceRTL: false })
    expect(flagsFor('rtl')).toEqual({ allowRTL: true, forceRTL: true })
  })
})
