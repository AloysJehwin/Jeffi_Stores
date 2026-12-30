import { describe, it, expect, beforeEach } from 'vitest'
import {
  CONSENT_COOKIE,
  ECOM_CONSENT_REGIONS,
  ECOM_GTM_ID,
  ecomTagManagerId,
  gtagBootstrapScript,
  resolveGoogleTag,
  resolveTagManagerId,
  validateGoogleTagSetting,
} from '@/lib/analytics/google-tag'

describe('ecomTagManagerId', () => {
  it('counts the pages of the ecom host, and never a preview made for a shop', () => {
    for (const path of ['/', '/pricing', '/signin', '/store-previews', null]) expect(ecomTagManagerId(path)).toBe(ECOM_GTM_ID)
    for (const path of ['/store-preview/abc', '/store-preview/abc/products/x']) expect(ecomTagManagerId(path)).toBeNull()
  })
})

describe('validateGoogleTagSetting', () => {
  it('accepts and upper-cases GT-, G- and AW- tag ids', () => {
    expect(validateGoogleTagSetting('google_tag_id', ' g-ab12cd34ef ')).toEqual({ ok: true, value: 'G-AB12CD34EF' })
    expect(validateGoogleTagSetting('google_tag_id', 'GT-NM2C3M85')).toEqual({ ok: true, value: 'GT-NM2C3M85' })
    expect(validateGoogleTagSetting('google_tag_id', 'AW-123456789')).toEqual({ ok: true, value: 'AW-123456789' })
  })

  it('rejects malformed tag ids', () => {
    for (const bad of ['UA-1234-1', 'G-', 'GTM-ABCD12', 'G-AB CD', '<script>']) {
      expect(validateGoogleTagSetting('google_tag_id', bad).ok).toBe(false)
    }
  })

  it('conversion id must be AW- plus digits', () => {
    expect(validateGoogleTagSetting('google_ads_conversion_id', 'aw-987654321')).toEqual({
      ok: true,
      value: 'AW-987654321',
    })
    expect(validateGoogleTagSetting('google_ads_conversion_id', 'G-ABC12345').ok).toBe(false)
    expect(validateGoogleTagSetting('google_ads_conversion_id', 'AW-12ab').ok).toBe(false)
  })

  it('conversion label is the send_to suffix, case kept', () => {
    expect(validateGoogleTagSetting('google_ads_conversion_label', 'AbC-D_efG-h12')).toEqual({
      ok: true,
      value: 'AbC-D_efG-h12',
    })
    expect(validateGoogleTagSetting('google_ads_conversion_label', 'AW-1/abc').ok).toBe(false)
    expect(validateGoogleTagSetting('google_ads_conversion_label', 'abc').ok).toBe(false)
  })

  it('Tag Manager container must be GTM- plus letters and digits', () => {
    expect(validateGoogleTagSetting('google_tag_manager_id', ' gtm-wqp6sn4r ')).toEqual({ ok: true, value: 'GTM-WQP6SN4R' })
    expect(validateGoogleTagSetting('google_tag_manager_id', 'G-AB12CD34EF').ok).toBe(false)
    const asTag = validateGoogleTagSetting('google_tag_id', 'GTM-WQP6SN4R')
    expect(asTag.ok).toBe(false)
    expect(asTag.ok ? '' : asTag.error).toMatch(/Tag Manager/)
  })

  it('picks the id out of a pasted install snippet', () => {
    const gtag = '<script async src="https://www.googletagmanager.com/gtag/js?id=AW-18636379112"></script>'
    expect(validateGoogleTagSetting('google_tag_id', gtag)).toEqual({ ok: true, value: 'AW-18636379112' })
    const gtm = "<script>(function(w,d,s,l,i){})(window,document,'script','dataLayer','GTM-WQP6SN4R');</script>"
    expect(validateGoogleTagSetting('google_tag_manager_id', gtm)).toEqual({ ok: true, value: 'GTM-WQP6SN4R' })
    const sendTo = "gtag('event', 'conversion', {'send_to': 'AW-123456789/AbC-D_efG-h12'});"
    expect(validateGoogleTagSetting('google_ads_conversion_id', sendTo)).toEqual({ ok: true, value: 'AW-123456789' })
    expect(validateGoogleTagSetting('google_ads_conversion_label', sendTo)).toEqual({ ok: true, value: 'AbC-D_efG-h12' })
  })

  it('empty clears any field', () => {
    expect(validateGoogleTagSetting('google_ads_conversion_label', '  ')).toEqual({ ok: true, value: '' })
  })
})

describe('resolveGoogleTag', () => {
  const none = { tagId: '', conversionId: '', conversionLabel: '' }

  it('a store without a tag loads nothing, the flagship included (no code fallback)', () => {
    expect(resolveGoogleTag(none)).toEqual({ tagIds: [], conversionSendTo: null })
  })

  it("loads the flagship's tag from its settings like any store's", () => {
    expect(resolveGoogleTag({ ...none, tagId: 'GT-NM2C3M85' })).toEqual({ tagIds: ['GT-NM2C3M85'], conversionSendTo: null })
  })

  it('uses the store tag, adds the Ads id once and builds send_to', () => {
    expect(
      resolveGoogleTag({
        tagId: 'G-STORE1234',
        conversionId: 'AW-111222333',
        conversionLabel: 'lbl_123',
      })
    ).toEqual({ tagIds: ['G-STORE1234', 'AW-111222333'], conversionSendTo: 'AW-111222333/lbl_123' })
    expect(
      resolveGoogleTag({ tagId: 'AW-111222333', conversionId: 'AW-111222333', conversionLabel: '' })
    ).toEqual({ tagIds: ['AW-111222333'], conversionSendTo: null })
  })

  it('ignores an invalid stored value', () => {
    expect(resolveGoogleTag({ ...none, tagId: 'bogus' }).tagIds).toEqual([])
  })
})

describe('gtagBootstrapScript consent defaults', () => {
  type W = Window & { dataLayer: unknown[][]; jeffiAds?: { sendTo: string | null }; jeffiConsent?: boolean }
  const w = window as unknown as W
  const run = (src: string) => new Function(src)()
  const calls = () => w.dataLayer.map(a => Array.from(a as ArrayLike<unknown>))
  const cfg = { tagIds: ['G-STORE1234', 'AW-111222333'], conversionSendTo: 'AW-111222333/lbl_123' }

  beforeEach(() => {
    w.dataLayer = []
    delete w.jeffiConsent
    document.cookie = `${CONSENT_COOKIE}=; Max-Age=0; Path=/`
  })

  it('denies every storage type before config when no choice is stored', () => {
    run(gtagBootstrapScript(cfg, true))
    const c = calls()
    expect(c[0]).toEqual([
      'consent',
      'default',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
        wait_for_update: 500,
      },
    ])
    expect(c.some(x => x[0] === 'consent' && x[1] === 'update')).toBe(false)
    const firstConfig = c.findIndex(x => x[0] === 'config')
    expect(firstConfig).toBeGreaterThan(0)
    expect(c.filter(x => x[0] === 'config').map(x => x[1])).toEqual(['G-STORE1234', 'AW-111222333'])
    expect(w.jeffiAds).toEqual({ sendTo: 'AW-111222333/lbl_123' })
    expect(w.jeffiConsent).toBe(true)
  })

  it('applies a stored choice before config fires', () => {
    document.cookie = `${CONSENT_COOKIE}=v1.1.0; Path=/`
    run(gtagBootstrapScript(cfg, true))
    const c = calls()
    const update = c.findIndex(x => x[0] === 'consent' && x[1] === 'update')
    expect(c[update][2]).toEqual({
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    })
    expect(update).toBeLessThan(c.findIndex(x => x[0] === 'config'))
  })

  it('limits the default to the given regions on ecom; store hosts keep the denial for everyone', () => {
    run(gtagBootstrapScript(cfg, true, ECOM_CONSENT_REGIONS))
    expect(calls()[0]).toEqual([
      'consent',
      'default',
      {
        region: [...ECOM_CONSENT_REGIONS],
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
        wait_for_update: 500,
      },
    ])
    expect(w.jeffiConsent).toBe(true)
    expect(gtagBootstrapScript(cfg, true, [])).toBe(gtagBootstrapScript(cfg, true))
    expect(gtagBootstrapScript(cfg, true)).not.toContain('region')
  })

  it('sets no consent state off the storefront', () => {
    run(gtagBootstrapScript(cfg, false))
    expect(calls().some(x => x[0] === 'consent')).toBe(false)
    expect(w.jeffiConsent).toBeUndefined()
  })
})

describe('resolveTagManagerId', () => {
  it('loads a valid container and nothing otherwise', () => {
    expect(resolveTagManagerId('gtm-abcd123')).toBe('GTM-ABCD123')
    expect(resolveTagManagerId('')).toBeNull()
    expect(resolveTagManagerId('GTM-')).toBeNull()
  })
})
