import { describe, it, expect } from 'vitest'
import { isTestNumber, mayReach } from '@controller/lib/outreach/reach'

describe('mayReach', () => {
  const tests = ['+919876543210']
  it('live outreach on reaches everyone', () => {
    expect(mayReach({ enabled: true, test_numbers: [] }, '+919000000000')).toBe(true)
  })
  it('live outreach off reaches only the test numbers', () => {
    expect(mayReach({ enabled: false, test_numbers: tests }, '+919876543210')).toBe(true)
    expect(mayReach({ enabled: false, test_numbers: tests }, '+919000000000')).toBe(false)
    expect(mayReach({ enabled: false, test_numbers: [] }, '+919876543210')).toBe(false)
  })
  it('a missing state reaches no one', () => {
    expect(mayReach(null, '+919876543210')).toBe(false)
    expect(mayReach(undefined, '+919876543210')).toBe(false)
  })
})

describe('isTestNumber', () => {
  it('is one of the program test numbers; a missing state has none', () => {
    expect(isTestNumber({ test_numbers: ['+919876543210'] }, '+919876543210')).toBe(true)
    expect(isTestNumber({ test_numbers: ['+919876543210'] }, '+919000000000')).toBe(false)
    expect(isTestNumber(null, '+919876543210')).toBe(false)
  })
})
