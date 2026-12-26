import { describe, it, expect } from 'vitest'
import { kitExtras, setKitExtras } from '@/lib/marketplace/kit-extras'

describe('a channel kit\'s settings hooks', () => {
  it('keeps prepare and shown for a kit that has them, nothing for one that has neither', () => {
    setKitExtras('hooked', {
      prepare: c => ({ ...c, fields: { ...c.fields, token: 't-1' } }),
      shown: c => ({ token: c?.fields.token ?? '' }),
    })
    setKitExtras('plain', {})
    const k = kitExtras('hooked')!
    const prepared = k.prepare!({ mode: 'live', fields: { key: 'k' } })
    expect(prepared.fields).toEqual({ key: 'k', token: 't-1' })
    expect(k.shown!(prepared)).toEqual({ token: 't-1' })
    expect(kitExtras('plain')).toBeNull()
    expect(kitExtras('nowhere')).toBeNull()
  })

  it('the registry brings eBay\'s: a deletion token on the first save, shown, then kept', async () => {
    await import('@/lib/marketplace/registry')
    const k = kitExtras('ebay')!
    const first: any = k.prepare!({ mode: 'live', fields: { client_id: 'a' } })
    expect(first.fields.verification_token).toMatch(/^[A-Za-z0-9_-]{32,80}$/)
    expect(k.prepare!(first).fields.verification_token).toBe(first.fields.verification_token)
    expect(k.shown!(first)).toEqual({ verification_token: first.fields.verification_token })
    expect(k.shown!(null)).toEqual({})
  })
})
