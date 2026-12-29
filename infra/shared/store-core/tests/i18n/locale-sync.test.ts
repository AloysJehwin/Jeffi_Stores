// A customer's saved language against the device's cookie when they sign in.
import { describe, it, expect } from 'vitest'
import { planLocaleSync as plan } from '@/lib/i18n/locale-sync'

const enabled = ['en', 'ta', 'hi'] as const
const planLocaleSync = (p: Omit<Parameters<typeof plan>[0], 'defaultLocale'>) => plan({ ...p, defaultLocale: 'en' })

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

  it('adopts the language of the page when nothing is saved or picked, unless it is the first one of the store', () => {
    expect(planLocaleSync({ saved: null, cookie: null, current: 'hi', enabled })).toEqual({ kind: 'adopt', locale: 'hi' })
    // What they picked comes before the page they happen to be on.
    expect(planLocaleSync({ saved: null, cookie: 'en', current: 'hi', enabled })).toEqual({ kind: 'adopt', locale: 'en' })
    expect(plan({ saved: null, cookie: null, current: 'hi', defaultLocale: 'hi', enabled })).toEqual({ kind: 'none' })
    expect(planLocaleSync({ saved: 'ta', cookie: 'ta', current: 'hi', enabled })).toEqual({ kind: 'none' })
  })

  it('ignores languages the store does not offer', () => {
    expect(planLocaleSync({ saved: 'gu', cookie: 'hi', current: 'hi', enabled })).toEqual({ kind: 'none' })
    expect(planLocaleSync({ saved: null, cookie: 'gu', current: 'en', enabled })).toEqual({ kind: 'none' })
    expect(planLocaleSync({ saved: null, cookie: null, current: 'gu', enabled })).toEqual({ kind: 'none' })
    expect(planLocaleSync({ saved: 'gu', cookie: null, current: 'hi', enabled })).toEqual({ kind: 'none' })
  })
})
