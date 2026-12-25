'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { LIVE_EVENT } from '@/lib/client/live-refresh'
import Ltr from '@/components/ui/Ltr'

// Whole rupees, the minus before the sign; a balance that rounds to zero has none ("₹-0" and "₹-6" before).
const inr = (n: number) => {
  const whole = Math.round(n) || 0
  return `${whole < 0 ? '-' : ''}₹${Math.abs(whole).toLocaleString('en-IN')}`
}

/**
 * Top-nav shipping-wallet balance. Rendered only for platform-Delhivery tenants (the layout gates
 * on that). Server passes the initial balance so there is no load flash; it re-reads on focus,
 * after a top-up elsewhere (the `wallet:changed` window event) and on a live refresh.
 */
export default function WalletBadge({
  initialBalance,
  initialMinBalance,
  initialUnlimited = false,
}: {
  initialBalance: number
  initialMinBalance: number
  initialUnlimited?: boolean
}) {
  const t = useTranslations('admin.commerce')
  const host = useAdminHost()
  const [balance, setBalance] = useState(initialBalance)
  const [minBalance, setMinBalance] = useState(initialMinBalance)
  const [unlimited, setUnlimited] = useState(initialUnlimited)

  useEffect(() => {
    let alive = true
    const refresh = async () => {
      try {
        const r = await fetch('/api/admin/financial/wallet/topup', { cache: 'no-store' })
        if (!r.ok) return
        const w = await r.json()
        if (!alive) return
        setBalance(Number(w.balance) || 0)
        setMinBalance(Number(w.minBalance) || 0)
        setUnlimited(w.unlimited === true)
      } catch {
        /* keep the last known balance */
      }
    }
    const onFocus = () => refresh()
    window.addEventListener('focus', onFocus)
    window.addEventListener('wallet:changed', refresh as EventListener)
    window.addEventListener(LIVE_EVENT, onFocus)
    return () => {
      alive = false
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('wallet:changed', refresh as EventListener)
      window.removeEventListener(LIVE_EVENT, onFocus)
    }
  }, [])

  const low = !unlimited && balance < minBalance
  return (
    <Link
      href={ap('/admin/wallet', host)}
      title={low ? t('shared.walletBadge.low') : t('shared.walletBadge.balance')}
      className={`inline-flex items-center gap-1.5 h-7 whitespace-nowrap px-2.5 rounded-full text-xs font-semibold transition-colors max-md:relative max-md:hit-44 ${
        low
          ? 'bg-amber-400/90 text-amber-950 hover:bg-amber-300'
          : 'bg-white/15 text-white hover:bg-white/25'
      }`}
    >
      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 10h18M3 10a2 2 0 012-2h14a2 2 0 012 2M3 10v8a2 2 0 002 2h14a2 2 0 002-2v-8m-4 4h.01"
        />
      </svg>
      {unlimited ? t('shared.walletBadge.unlimited') : <Ltr>{inr(balance)}</Ltr>}
    </Link>
  )
}
