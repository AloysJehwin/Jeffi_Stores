// A customer's saved language against the device's cookie when they sign in.
import { describe, it, expect } from 'vitest'
import { planLocaleSync } from '@/lib/i18n/locale-sync'

const enabled = ['en', 'ta', 'hi'] as const

describe('planLocaleSync', () => {
  it('applies the saved language over another cookie, reloading only when the page differs', () => {
    expect(planLocaleSync({ saved: 'ta', cookie: 'hi', current: 'hi', enabled })).toEqual({ kind: 'apply', locale: 'ta', reload: true })
    expect(planLocaleSync({ saved: 'ta', cookie: null, current: 'en', enabled })).toEqual({ kind: 'apply', locale: 'ta', reload: true })
    expect(planLocaleSync({ saved: 'ta', cookie: null, current: 'ta', enabled })).toEqual({ kind: 'apply', locale: 'ta', reload: false })
  })

  it('leaves things alone when the cookie already matches', () => {
    expect(planLocaleSync({ saved: 'ta', cookie: 'ta', current: 'ta', enabled })).toEqual({ kind: 'none' })
  })

  it('adopts the cookie when nothing is saved', () => {
    expect(planLocaleSync({ saved: null, cookie: 'hi', current: 'hi', enabled })).toEqual({ kind: 'adopt', locale: 'hi' })
    expect(planLocaleSync({ saved: null, cookie: null, current: 'en', enabled })).toEqual({ kind: 'none' })
  })

  it('ignores languages the store does not offer', () => {
    expect(planLocaleSync({ saved: 'gu', cookie: 'hi', current: 'hi', enabled })).toEqual({ kind: 'none' })
    expect(planLocaleSync({ saved: null, cookie: 'gu', current: 'en', enabled })).toEqual({ kind: 'none' })
  })
})
