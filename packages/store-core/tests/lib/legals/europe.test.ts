import { describe, it, expect } from 'vitest'
import { isEuropeanStore, LEGAL_NOTICE } from '@/lib/legals/europe'

describe('isEuropeanStore', () => {
  it('covers the EU, the EEA states outside it and the UK', () => {
    for (const code of ['DE', 'FR', 'AT', 'IE', 'NL', 'GB', 'NO', 'IS', 'LI']) expect(isEuropeanStore(code)).toBe(true)
    expect(isEuropeanStore(' de ')).toBe(true)
  })

  it('leaves out India, the US, other countries and a missing country', () => {
    for (const code of ['IN', 'US', 'AE', 'CH', 'CA']) expect(isEuropeanStore(code)).toBe(false)
    for (const none of ['', null, undefined]) expect(isEuropeanStore(none)).toBe(false)
  })

  it('names the legal notice page', () => {
    expect(LEGAL_NOTICE).toBe('legal-notice')
  })
})
