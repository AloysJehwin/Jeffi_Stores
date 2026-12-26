import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import ConsentScript from '@/components/visitor/ConsentScript'
import { CONSENT_COOKIE } from '@/lib/analytics/google-tag'
import { saveConsent } from '@/lib/client/consent'

const GTAG = 'https://www.googletagmanager.com/gtag/js?id=G-ABC1234'
const ADS = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1'

beforeEach(() => {
  document.cookie = `${CONSENT_COOKIE}=; Max-Age=0; Path=/`
})
afterEach(() => {
  cleanup()
  document.querySelectorAll('script[id]').forEach(s => s.remove())
})

describe('ConsentScript', () => {
  it('adds nothing before a choice, nor after "Reject"', () => {
    render(<ConsentScript id="gtag-js" src={GTAG} purpose="measure" />)
    expect(document.getElementById('gtag-js')).toBeNull()
    act(() => saveConsent({ analytics: false, ads: false }))
    expect(document.getElementById('gtag-js')).toBeNull()
  })

  it('adds the script right after the choice allows it, once', () => {
    render(<ConsentScript id="gtag-js" src={GTAG} purpose="measure" />)
    act(() => saveConsent({ analytics: true, ads: false }))
    act(() => saveConsent({ analytics: true, ads: true }))
    const added = document.querySelectorAll('#gtag-js')
    expect(added).toHaveLength(1)
    expect((added[0] as HTMLScriptElement).src).toBe(GTAG)
  })

  it('an ads script waits for ads; a stored choice loads it on mount', () => {
    saveConsent({ analytics: true, ads: false })
    render(<ConsentScript id="adsbygoogle" src={ADS} purpose="ads" crossOrigin />)
    expect(document.getElementById('adsbygoogle')).toBeNull()
    cleanup()
    saveConsent({ analytics: false, ads: true })
    render(<ConsentScript id="adsbygoogle" src={ADS} purpose="ads" crossOrigin />)
    const s = document.getElementById('adsbygoogle') as HTMLScriptElement
    expect(s.src).toBe(ADS)
    expect(s.crossOrigin).toBe('anonymous')
  })
})
