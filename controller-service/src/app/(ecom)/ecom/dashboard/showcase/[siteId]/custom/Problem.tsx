'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Wallet } from 'lucide-react'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import { alertCls, noteCls, primaryBtn } from '../../../../onboard/ui'
import type { CustomAnswer } from './api'

// i18n-keys: controller.ecom.showcaseCustom.problem.*
const KNOWN = ['wallet_low', 'price_changed', 'ai_down', 'wallet_unavailable', 'cannot_make', 'busy', 'stage', 'running', 'apply_failed', 'changes_used', 'wishes', 'no_old']

/** Why a step of the owner's did not happen, in their words; a wallet too low says by how much, with the way to add. */
export default function Problem({ answer }: { answer: CustomAnswer | null }) {
  const t = useTranslations('controller.ecom.showcaseCustom.problem')
  const money = usePlatformMoney()
  if (!answer || answer.ok) return null
  const code = KNOWN.includes(answer.code ?? '') ? answer.code! : 'error'
  if (code === 'wallet_low')
    return (
      <div role="alert" className={`${noteCls} ${alertCls} flex flex-wrap items-center justify-between gap-3`}>
        <span>{t('wallet_low', { balance: money(answer.balanceInr ?? 0, { fractionDigits: 2 }), needed: money(answer.neededInr ?? 0, { fractionDigits: 2 }) })}</span>
        <Link href={answer.topUpUrl ?? '/dashboard/wallet'} className={primaryBtn}>
          <Wallet className="h-4 w-4" aria-hidden /> {t('topUp')}
        </Link>
      </div>
    )
  return <p role="alert" className={`${noteCls} ${alertCls}`}>{t(code)}</p>
}
