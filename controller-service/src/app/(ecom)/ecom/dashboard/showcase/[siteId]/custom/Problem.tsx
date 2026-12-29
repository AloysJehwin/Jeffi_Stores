'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Wallet } from 'lucide-react'
import { priceText } from '@controller/lib/showcase-custom/price-text'
import { alertCls, noteCls, primaryBtn } from '../../../../onboard/ui'
import type { CustomAnswer } from './api'

// i18n-keys: controller.ecom.showcaseCustom.problem.*
const KNOWN = ['wallet_low', 'price_changed', 'no_price', 'ai_down', 'wallet_unavailable', 'cannot_make', 'busy', 'stage', 'running', 'apply_failed', 'changes_used', 'wishes', 'no_old']

/** Why a step of the owner's did not happen, in their words; a wallet too low says by how much, in its own currency,
 *  with the way to add. It scrolls into view, clear of a bar at the foot of a phone's screen, and stays until solved. */
export default function Problem({ answer, className = '' }: { answer: CustomAnswer | null; className?: string }) {
  const t = useTranslations('controller.ecom.showcaseCustom.problem')
  const locale = useLocale()
  const box = useRef<HTMLDivElement>(null)
  const shown = !!answer && !answer.ok
  useEffect(() => {
    if (shown) box.current?.scrollIntoView?.({ block: 'nearest' })
  }, [shown, answer])
  if (!answer || answer.ok) return null
  const code = KNOWN.includes(answer.code ?? '') ? answer.code! : 'error'
  const cls = `${noteCls} ${alertCls} scroll-mt-20 scroll-mb-28 ${className}`
  if (code === 'wallet_low') {
    // Without a wallet of its own the store has nothing in it, and the whole price is short.
    const balance = answer.balance ?? (answer.price ? { amount: 0, currency: answer.price.currency } : null)
    const needed = answer.needed ?? answer.price ?? null
    return (
      <div ref={box} role="alert" className={`${cls} flex flex-wrap items-center justify-between gap-3`}>
        <span className="min-w-0 break-words">{balance && needed ? t('wallet_low', { balance: priceText(balance, locale), needed: priceText(needed, locale) }) : t('error')}</span>
        <Link href={answer.topUpUrl ?? '/dashboard/wallet'} className={`${primaryBtn} max-md:w-full`}>
          <Wallet className="h-4 w-4" aria-hidden /> {t('topUp')}
        </Link>
      </div>
    )
  }
  return <div ref={box} role="alert" className={`${cls} break-words`}>{t(code)}</div>
}
