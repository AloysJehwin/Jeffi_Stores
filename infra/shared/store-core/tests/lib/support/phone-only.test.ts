import { describe, it, expect } from 'vitest'
import { isPhoneOnlyText } from '@/lib/support/phone-only'

describe('isPhoneOnlyText', () => {
  it('matches the stored marker, with or without the type', () => {
    expect(isPhoneOnlyText('[unsupported message type]')).toBe(true)
    expect(isPhoneOnlyText('[unsupported message type: poll]')).toBe(true)
    expect(isPhoneOnlyText(' [unsupported message type: view-once] ')).toBe(true)
  })

  it('does not match real text, text that mentions it, or nothing', () => {
    expect(isPhoneOnlyText('Hello')).toBe(false)
    expect(isPhoneOnlyText('see [unsupported message type]')).toBe(false)
    expect(isPhoneOnlyText('')).toBe(false)
    expect(isPhoneOnlyText(null)).toBe(false)
  })
})
