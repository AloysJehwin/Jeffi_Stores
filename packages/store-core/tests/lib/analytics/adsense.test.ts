import { describe, it, expect, beforeEach } from 'vitest'
import { adsenseInitScript } from '@/lib/analytics/adsense'
import { CONSENT_COOKIE } from '@/lib/analytics/google-tag'

type Queue = { requestNonPersonalizedAds?: number; pauseAdRequests?: number }
const run = (script: string) => {
  delete (window as unknown as { adsbygoogle?: unknown }).adsbygoogle
  new Function(script)()
  return (window as unknown as { adsbygoogle: Queue }).adsbygoogle
}

beforeEach(() => {
  document.cookie = `${CONSENT_COOKIE}=; Max-Age=0; Path=/`
})

describe('adsenseInitScript', () => {
  it('an Indian store keeps today\'s script: personalised only after ads are accepted', () => {
    expect(adsenseInitScript(false)).toBe(adsenseInitScript())
    expect(run(adsenseInitScript()).requestNonPersonalizedAds).toBe(1)
    document.cookie = `${CONSENT_COOKIE}=v1.0.1; Path=/`
    expect(run(adsenseInitScript()).requestNonPersonalizedAds).toBe(0)
  })

  it('a store in Europe always asks for non-personalised ads, even after "Accept all"', () => {
    document.cookie = `${CONSENT_COOKIE}=v1.1.1; Path=/`
    const script = adsenseInitScript(true)
    expect(script).not.toContain(CONSENT_COOKIE)
    expect(run(script).requestNonPersonalizedAds).toBe(1)
  })
})
