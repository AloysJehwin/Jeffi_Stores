'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { useBenefitText, useCouponUntil } from './_ui/CouponField'
import { announceCoupon, takeCoupon, tellLinkFirst } from './_ui/coupons'

// i18n-keys: controller.ecom.coupons.refused.*

/** How long a notice with a button stays (ToastContext). */
const SAID_MS = 7000

// The coupon of a link (/?coupon=CODE, kept in a cookie: lib/platform-coupons/link.ts), taken by itself as soon as the
// owner is signed in, and said once: what it gives, or why it can't be used. Renders nothing.
export default function CouponLink({ code, signedIn }: { code: string | null; signedIn: boolean }) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const words = useBenefitText()
  const until = useCouponUntil()
  const tried = useRef<string | null>(null)
  const said = useRef<(() => void) | null>(null)

  useEffect(() => {
    if (!code || tried.current === code) return
    // Known before the owner signs in, so the welcome card waits on the page they come to.
    said.current ??= tellLinkFirst()
    if (!signedIn) return
    tried.current = code
    const done = said.current
    const say = (message: string, type: 'success' | 'warning', sub: string) => {
      showToast(message, type, { sub, action: { label: t('studio.gift.gotIt'), onClick: done } })
      setTimeout(done, SAID_MS)
    }
    void takeCoupon(code, 'link').then(r => {
      if ('coupon' in r) {
        announceCoupon()
        const gives = r.coupon.benefits.map(b => words(b.benefit))
        return say(t('coupons.link.taken', { code }), 'success', [...gives, until(r.coupon.usableUntil)].filter(Boolean).join(' · '))
      }
      if ('failed' in r || r.reason === 'tooManyTries') {
        // No answer: the cookie keeps the code, and it is tried again with the next page.
        tried.current = null
        said.current = null
        return done()
      }
      say(t('coupons.link.refused', { code }), 'warning', t(`coupons.refused.${r.reason}`))
    })
  }, [code, signedIn, showToast, t, words, until])

  return null
}
