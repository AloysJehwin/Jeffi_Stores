'use client'

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { intlTag } from '@jeffi/i18n'
import { Loader2, TicketPercent, X } from 'lucide-react'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import { benefitWords } from '@controller/lib/platform-coupons/terms'
import { COUPON_LIMITS, type CouponBenefitKind, type CouponSource, type OwnerCoupon } from '@controller/lib/platform-coupons/types'
import { errorCls, fieldInput, fieldLabel, secondaryBtn } from '../onboard/ui'
import { couponsChanged, onCouponsChanged, takeCoupon } from './coupons'

// i18n-keys: controller.ecom.coupons.gives.*
// i18n-keys: controller.ecom.coupons.refused.*

/** What a benefit gives, in the reader's words. */
export function useBenefitText(): (benefit: OwnerCoupon['benefits'][number]['benefit']) => string {
  const t = useTranslations('controller.ecom')
  const money = usePlatformMoney()
  return benefit => {
    const { key, values } = benefitWords(benefit, inr => money(inr, { fractionDigits: 0 }))
    return t(`coupons.gives.${key}`, values)
  }
}

/** A coupon's day, in the reader's words. */
export function useCouponDay(): (iso: string) => string {
  const locale = useLocale()
  return iso => new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'long', year: 'numeric' })
}

/** The owner's coupons that lower a purchase here (`kinds`), and a field for a code. `onChange`: the price has to be read again. */
export default function CouponField({ from, kinds, onChange, className = '' }: { from: CouponSource; kinds: readonly CouponBenefitKind[]; onChange?: () => void; className?: string }) {
  const t = useTranslations('controller.ecom')
  const words = useBenefitText()
  const money = usePlatformMoney()
  const day = useCouponDay()
  const id = useId()
  const [mine, setMine] = useState<OwnerCoupon[]>([])
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Rupees the code just taken put into the wallet.
  const [credited, setCredited] = useState(0)

  const load = useCallback(async () => {
    const r = await fetch('/api/ecom/coupons', { cache: 'no-store' }).catch(() => null)
    if (r?.ok) setMine((await r.json()).coupons ?? [])
  }, [])
  useEffect(() => void load(), [load])
  // One that came by a link or an offer meanwhile lowers the price here too.
  const own = useRef(false)
  useEffect(
    () =>
      onCouponsChanged(() => {
        if (own.current) return
        void load()
        onChange?.()
      }),
    [load, onChange]
  )
  const changed = () => {
    own.current = true
    couponsChanged()
    own.current = false
    onChange?.()
  }

  async function take(e: FormEvent) {
    e.preventDefault()
    if (busy || !code.trim()) return
    setBusy(true)
    setError(null)
    setCredited(0)
    const r = await takeCoupon(code, from)
    if ('coupon' in r) {
      const got = r.coupon
      setMine(list => [got, ...list.filter(c => c.claimId !== got.claimId)])
      setCode('')
      if (!mine.some(c => c.claimId === got.claimId))
        setCredited(got.benefits.reduce((sum, { benefit: b, state }) => (b.kind === 'wallet_credit' && state === 'used' ? sum + b.amountInr : sum), 0))
      // Taken, but for something else: said, so nobody waits for a lower price here.
      const left = got.benefits.filter(b => b.state !== 'used')
      if (left.length && !left.some(b => kinds.includes(b.benefit.kind))) setError(t('coupons.notHere', { gives: left.map(b => words(b.benefit)).join(' · ') }))
      changed()
    } else setError('reason' in r ? t(`coupons.refused.${r.reason}`) : t('coupons.failed'))
    setBusy(false)
  }

  async function drop(c: OwnerCoupon) {
    setBusy(true)
    const r = await fetch(`/api/ecom/coupons/${c.claimId}`, { method: 'DELETE' }).catch(() => null)
    if (r?.ok) {
      setMine(list => list.filter(x => x.claimId !== c.claimId))
      changed()
    } else setError(t('coupons.failed'))
    setBusy(false)
  }

  const now = Date.now()
  const here = mine
    .filter(c => !c.usableUntil || Date.parse(c.usableUntil) > now)
    .map(c => ({ ...c, gives: c.benefits.filter(b => b.state !== 'used' && kinds.includes(b.benefit.kind)) }))
    .filter(c => c.gives.length)

  return (
    <div className={className}>
      {here.length > 0 && (
        <ul className="mb-3 space-y-2">
          {here.map(c => (
            <li key={c.claimId} className="flex items-start gap-2.5 rounded-2xl border border-dashed border-[var(--org-mint-deep)] px-3.5 py-2.5 text-sm">
              <TicketPercent className="mt-0.5 h-4 w-4 shrink-0 text-[var(--org-mint-deep)]" aria-hidden />
              <span className="min-w-0 flex-1">
                <bdi className="font-mono font-semibold text-foreground">{c.code}</bdi>
                {c.gives.map((b, i) => (
                  <span key={i} className="block break-words text-foreground-secondary">{words(b.benefit)}</span>
                ))}
                {c.usableUntil && <span className="block text-xs text-foreground-muted">{t('coupons.until', { date: day(c.usableUntil) })}</span>}
              </span>
              {c.benefits.every(b => b.state === 'open') && (
                <button type="button" onClick={() => void drop(c)} disabled={busy} aria-label={t('coupons.remove', { code: c.code })} className="ecom-focus relative hit-44 -me-1 rounded-full p-1.5 max-md:p-2 text-foreground-muted hover:text-foreground">
                  <X className="h-4 w-4" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={e => void take(e)}>
        <label htmlFor={id} className={fieldLabel}>{t('coupons.label')}</label>
        <div className="flex items-stretch gap-2">
          <input
            id={id}
            value={code}
            onChange={e => setCode(e.target.value.toUpperCase())}
            maxLength={COUPON_LIMITS.codeMax}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            dir="ltr"
            aria-invalid={!!error}
            aria-describedby={error ? `${id}-error` : undefined}
            className={`${fieldInput} min-w-0 flex-1 font-mono rtl:text-end`}
          />
          <button type="submit" disabled={busy || !code.trim()} className={`${secondaryBtn} shrink-0`}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {t('coupons.apply')}
          </button>
        </div>
        {credited > 0 && (
          <p role="status" className="mt-1.5 break-words text-sm text-foreground">
            {t.rich('coupons.inWallet', {
              amount: money(credited, { fractionDigits: 0 }),
              link: chunks => (from === 'billing' ? <Link href="/dashboard/wallet" className="ecom-focus rounded ecom-accent-text font-semibold underline">{chunks}</Link> : chunks),
            })}
          </p>
        )}
        {error && <p id={`${id}-error`} role="alert" className={`mt-1.5 break-words text-sm ${errorCls}`}>{error}</p>}
      </form>
    </div>
  )
}
