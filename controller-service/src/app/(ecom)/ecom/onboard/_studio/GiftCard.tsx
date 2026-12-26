'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { BadgePercent, Gift, X } from 'lucide-react'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import { studioGet, type DesignQuote } from './api'
import { paysHere } from './pay'

// The AI site generation at half price (free for owners promised it before payment moved into Your site), announced once
// when the owner starts onboarding: a card that springs in at the corner with a burst of sparkles. Never blocks the page
// (no overlay, no focus trap) and can be dismissed. On phones it stands in the page above the step, so it covers no button.

const SEEN_KEY = 'jeffi:studio-gift-seen'

const SPARKS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2 + (i % 2 ? 0.2 : -0.1)
  const dist = 46 + (i % 3) * 16
  return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist, size: i % 3 === 0 ? 7 : 5, delay: 0.25 + (i % 4) * 0.04, star: i % 3 === 0 }
})
const SPARK_COLORS = ['var(--org-burgundy)', 'var(--org-gold)', 'var(--org-sage-deep)', 'var(--org-rose-deep)']

function seenLocally(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export default function GiftCard({ seen, onSeen }: { seen: boolean; onSeen: () => void }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const money = usePlatformMoney()
  const [open, setOpen] = useState(false)
  // What the owner pays for it, when they pay in Your site (else it is free once the plan is paid).
  const [half, setHalf] = useState<DesignQuote['ai'] | null>(null)

  useEffect(() => {
    if (seen || seenLocally()) return
    let cancelled = false
    studioGet()
      .then(v => {
        if (cancelled || v.allowance.free !== 'available' || v.allowance.designPaid) return
        if (paysHere(v) && v.quote) setHalf(v.quote.ai)
        // A moment after the wizard settles, so it reads as a gift rather than an error.
        setTimeout(() => {
          if (cancelled) return
          setOpen(true)
          try {
            localStorage.setItem(SEEN_KEY, '1')
          } catch {}
          onSeen()
        }, 900)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
    // Once per mount: `seen` flips to true right after it shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          role="status"
          aria-live="polite"
          aria-label={half ? t('studio.gift.offerHeading') : t('studio.gift.heading')}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 48, scale: 0.86, rotate: -4 }}
          animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1, rotate: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.94 }}
          transition={reduce ? { duration: 0.2 } : { type: 'spring', stiffness: 260, damping: 18 }}
          className="fixed z-50 bottom-4 end-4 start-4 sm:start-auto sm:bottom-6 sm:end-6 sm:w-[22rem] pb-[env(safe-area-inset-bottom)] max-md:static max-md:mb-4 max-md:pb-0"
        >
          <div className="relative overflow-visible rounded-3xl max-md:rounded-2xl border border-[var(--org-apricot)] bg-surface-elevated p-5 pe-11 max-md:p-4 max-md:pe-11 shadow-[0_18px_50px_-12px_rgb(42_16_22/0.35)]">
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t('studio.gift.dismiss')}
              className="ecom-focus absolute end-1.5 top-1.5 inline-flex h-11 w-11 items-center justify-center rounded-full text-foreground-muted ecom-hover hover:text-foreground sm:end-3 sm:top-3 md:h-8 md:w-8"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="flex items-start gap-4">
              <div className="relative shrink-0">
                <motion.span
                  className="org-peach relative z-10 inline-flex h-12 w-12 items-center justify-center rounded-2xl"
                  animate={reduce ? undefined : { rotate: [0, -12, 10, -6, 0], scale: [1, 1.08, 1] }}
                  transition={reduce ? undefined : { delay: 0.35, duration: 0.8, ease: 'easeInOut' }}
                >
                  <Gift className="h-6 w-6 org-brown" />
                </motion.span>
                {!reduce &&
                  SPARKS.map((s, i) => (
                    <motion.span
                      key={i}
                      aria-hidden
                      className="pointer-events-none absolute left-1/2 top-1/2"
                      style={{ width: s.size, height: s.size, marginLeft: -s.size / 2, marginTop: -s.size / 2, background: SPARK_COLORS[i % SPARK_COLORS.length], borderRadius: s.star ? 1 : 999, rotate: s.star ? 45 : 0 }}
                      initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
                      animate={{ x: s.x, y: s.y, opacity: [0, 1, 1, 0], scale: [0.4, 1, 0.9, 0.6] }}
                      transition={{ delay: s.delay, duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
                    />
                  ))}
              </div>
              <div className="min-w-0">
                <div className="org-brown text-[11px] font-bold uppercase tracking-[0.18em]">{half ? t('studio.gift.offerHeading') : t('studio.gift.heading')}</div>
                <p className="mt-1 font-display text-lg font-black leading-snug text-foreground">{half ? t('studio.gift.halfTitle') : t('studio.gift.title')}</p>
                <p className="mt-1.5 text-sm text-foreground-secondary">
                  {half
                    ? t.rich('studio.gift.halfBody', {
                        list: money(half.listInr, { fractionDigits: 0 }),
                        price: money(half.priceInr, { fractionDigits: 0 }),
                        b: chunks => <span className="font-semibold text-foreground">{chunks}</span>,
                        s: chunks => <s>{chunks}</s>,
                      })
                    : t.rich('studio.gift.body', { b: chunks => <span className="font-semibold text-foreground">{chunks}</span> })}
                </p>
                <button type="button" onClick={() => setOpen(false)} className="ecom-focus mt-3 text-sm font-semibold org-brown hover:underline max-md:relative max-md:hit-44">
                  {t('studio.gift.gotIt')}
                </button>
              </div>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

/** The step's standing reminder: still free (or half price, paid for here), being used, already used, or paid for. */
export function FreeChip({ free, pay }: { free: 'available' | 'resume' | 'used' | null; pay?: 'here' | 'theme' | 'paid' }) {
  const t = useTranslations('controller.ecom')
  if (!free) return null
  const done = free === 'used'
  const label =
    pay === 'paid'
      ? done
        ? t('studio.gift.paidUsed')
        : t('studio.gift.paidChip')
      : (pay === 'here' || pay === 'theme') && free === 'available'
        ? t('studio.gift.halfChip')
        : free === 'available'
          ? t('studio.gift.freeAvailable')
          : free === 'resume'
            ? t('studio.gift.freeInProgress')
            : t('studio.gift.freeUsed')
  const Icon = pay === 'paid' ? BadgePercent : Gift
  return (
    <span title={label} className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${done ? 'bg-surface-secondary text-foreground-muted' : 'org-peach org-brown'}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  )
}
