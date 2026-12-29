'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowRight, Loader2, Share2 } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import { priceOf, priceSum, type ShownPrice } from '../../../_ui/shown-price'
import { billMonth, showcaseDay, type PricedSite } from '../hosting-text'
import { stepPays, type NextKind } from '../next-step'

// The band's buttons, as on the Overview's greeting band.
const BTN = 'inline-flex min-h-11 max-md:min-h-control max-w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 focus-visible:[outline-color:var(--org-gold)] max-md:w-full'
const PRIMARY = `${BTN} ecom-sheen bg-[var(--org-band-text)] text-[var(--org-band)]`
const edge = 'rgb(201 162 78 / 0.35)'

export type HostingAct = 'publish' | 'autopay' | 'renew_on' | 'resume'

export interface NextStepProps {
  s: PricedSite
  kind: NextKind
  busy: boolean
  /** A hosting action; `languages` takes the add-on along on the same payment. */
  onAct: (action: HostingAct, languages?: boolean) => void
  editHref: string
  subscribeHref: string
  /** The languages add-on, offered unticked on the payment that keeps a site in its free days live. */
  languages?: { price: ShownPrice; names: string } | null
}

/** The one thing to do now, in the owner's words: what they get, and its price beside the button. */
export default function NextStep({ s, kind, busy, onAct, editHref, subscribeHref, languages = null }: NextStepProps) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const { showToast } = useToast()
  const [langs, setLangs] = useState(false)
  const day = (iso: string) => showcaseDay(iso, locale)
  const offerLanguages = kind === 'pay' && !!languages
  // An open checkout asks its subscription's month (languages taken along too); before it, the site and what is ticked.
  const monthly = kind === 'finishPay' ? billMonth(s) : offerLanguages && langs ? priceSum(priceOf(s), languages!.price, locale) : priceOf(s).text

  const button = (label: string, run: () => void, icon?: ReactNode) => (
    <button type="button" onClick={run} disabled={busy} className={PRIMARY}>
      {busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden /> : icon}
      <span className="min-w-0 break-words">{label}</span>
    </button>
  )
  const link = (label: string, href: string) =>
    href.startsWith('/') ? (
      <Link href={href} className={PRIMARY}>
        <span className="min-w-0 break-words">{label}</span> <ArrowRight className="h-4 w-4 shrink-0 rtl:rotate-180" aria-hidden />
      </Link>
    ) : (
      <a href={href} className={PRIMARY}>
        <span className="min-w-0 break-words">{label}</span> <ArrowRight className="h-4 w-4 shrink-0 rtl:rotate-180" aria-hidden />
      </a>
    )

  async function share() {
    const url = `https://${s.host}`
    if (typeof navigator.share === 'function') {
      await navigator.share({ title: s.name, url }).catch(() => {})
      return
    }
    await navigator.clipboard?.writeText(url).then(
      () => showToast(t('showcase.site.copied'), 'success'),
      () => showToast(url, 'info')
    )
  }

  let title: string
  let body: string | null
  let action: ReactNode = null
  switch (kind) {
    case 'finish':
      title = t('showcase.next.finish.title')
      body = t('showcase.next.finish.body')
      action = link(t('showcase.next.finish.action'), editHref)
      break
    case 'publish':
      title = t('showcase.next.publish.title')
      body = t('showcase.next.publish.body', { days: SHOWCASE_TRIAL_DAYS, price: priceOf(s).text })
      action = button(t('showcase.next.publish.action'), () => onAct('publish'))
      break
    case 'pay':
      title = s.trialEndsAt ? t('showcase.next.pay.title', { date: day(s.trialEndsAt) }) : t('showcase.next.pay.titleSoon')
      body = s.trialEndsAt ? t('showcase.next.pay.body', { date: day(s.trialEndsAt) }) : t('showcase.next.pay.bodySoon')
      action = button(t('showcase.next.pay.action'), () => onAct('autopay', offerLanguages && langs))
      break
    case 'finishPay':
      title = t('showcase.next.finishPay.title')
      body = t('showcase.next.finishPay.body')
      action = s.checkoutUrl ? link(t('showcase.next.pay.action'), s.checkoutUrl) : null
      break
    case 'renew':
      title = s.endsAt ? t('showcase.next.renew.title', { date: day(s.endsAt) }) : t('showcase.next.renew.titleSoon')
      body = t('showcase.next.renew.body')
      action = button(t('showcase.next.renew.action'), () => onAct('renew_on'))
      break
    case 'resume':
      title = t('showcase.next.resume.title')
      body = t('showcase.site.pausedNote')
      action = button(t('showcase.site.goLive'), () => onAct('resume'))
      break
    case 'move':
      title = t('showcase.next.move.title')
      body = s.graceUntil ? t('showcase.next.move.bodyBy', { date: day(s.graceUntil) }) : t('showcase.next.move.body')
      action = link(t('showcase.actions.moveToSubscription'), subscribeHref)
      break
    case 'keep':
      // The choice itself (keep it, or a store) stands above the band (KeepOnline).
      title = s.status === 'paused' ? t('showcase.next.keep.offline') : t('showcase.next.keep.title')
      body = t('showcase.next.keep.body')
      break
    default: {
      const first = s.free && s.autopay && s.trialEndsAt ? billMonth(s) : null
      title = t('showcase.next.share.title')
      body = first ? t('showcase.next.share.bodyFirst', { price: first, date: day(s.trialEndsAt!) }) : t('showcase.next.share.body')
      action = button(t('showcase.next.share.action'), share, <Share2 className="h-4 w-4 shrink-0" aria-hidden />)
    }
  }

  return (
    <div id="next-step" tabIndex={-1} className="min-w-0 scroll-mt-24 outline-none">
      <h2 className="break-words font-display text-xl font-black leading-tight text-[var(--org-band-text)] [text-wrap:balance] sm:text-2xl">{title}</h2>
      {body && <p className="mt-2 break-words text-sm text-[var(--org-sand)] [text-wrap:pretty]">{body}</p>}
      {offerLanguages && (
        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm text-[var(--org-band-text)]" style={{ borderColor: edge }}>
          <input type="checkbox" checked={langs} onChange={e => setLangs(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--org-gold)]" />
          <span className="min-w-0 break-words">
            <span className="font-semibold">{t('showcase.next.languages', { price: languages!.price.text })}</span>
            {/* The languages are named in their card below: a phone keeps the step short. */}
            <span className="mt-0.5 block text-xs text-[var(--org-sand)] max-md:hidden">{t('showcase.next.languagesHint', { languages: languages!.names })}</span>
          </span>
        </label>
      )}
      {action && (
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          {action}
          {stepPays(kind) && monthly && <span className="text-sm font-semibold tabular-nums text-[var(--org-band-text)] max-md:w-full max-md:text-center">{t('showcase.next.price', { price: monthly })}</span>}
        </div>
      )}
    </div>
  )
}
