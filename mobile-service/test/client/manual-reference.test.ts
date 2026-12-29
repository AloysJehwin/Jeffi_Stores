import { describe, expect, it, vi } from 'vitest'

// The app's API client loads React Native; the rule needs none of it.
vi.mock('../../client/src/api/client', () => ({ api: vi.fn(), appFetch: vi.fn(), appHeaders: vi.fn(), authHeaders: vi.fn(), BASE_URL: '', errorText: vi.fn() }))

import * as app from '../../client/src/api/manualPay'
import * as web from '../../../infra/shared/store-core/src/lib/payments/manual-methods/reference'

// One rule for a reference in a store abroad: the app's copy must read every value as the web and the server do.
const SAMPLES = ['', 'ab', 'abc', 'abcd', '  9XK 12345  ', 'TX#12/34.56_7-8', 'a\tb  c', 'ÄBCD', 'ref;drop', 'x'.repeat(64), 'x'.repeat(65), ' 1234 ']

describe('manual payment reference', () => {
  it('takes 4 to 64 letters, digits, spaces and # / . _ -', () => {
    expect(web.referenceOk('9XK12345')).toBe(true)
    expect(web.referenceOk('  TX#12/34.56_7-8 ')).toBe(true)
    expect(web.referenceOk('abc')).toBe(false)
    expect(web.referenceOk('ref;drop')).toBe(false)
    expect(web.referenceOk('x'.repeat(65))).toBe(false)
    expect(web.normalizeReference('  9XK \t 12345 ')).toBe('9XK 12345')
  })

  it("is the app's rule too", () => {
    expect(app.REFERENCE_MAX).toBe(web.REFERENCE_MAX)
    for (const v of SAMPLES) {
      expect(app.normalizeReference(v)).toBe(web.normalizeReference(v))
      expect(app.referenceOk(v)).toBe(web.referenceOk(v))
    }
  })
})
