'use client'

import { createContext, useContext, useState, type CSSProperties, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import Toggle from '@/components/ui/Toggle'
import { usdText } from '@controller/lib/ecom/usd'
import { useVisitorAbroad } from '../_visitor/Visitor'

type UsdState = { rate: number; show: boolean; setShow: (show: boolean) => void }
const UsdContext = createContext<UsdState | null>(null)

/** Lets the prices inside show "≈ $25" to visitors outside India. `rate`: rupees to the dollar, null when unknown. */
export function UsdPrices({ rate, children }: { rate: number | null; children: ReactNode }) {
  const abroad = useVisitorAbroad()
  const [show, setShow] = useState(true)
  const value = abroad && rate && rate > 0 ? { rate, show, setShow } : null
  return <UsdContext.Provider value={value}>{children}</UsdContext.Provider>
}

/** The dollar figure beside a rupee price, never instead of it; nothing in India, without a rate or with the switch off. */
export function Usd({ inr, className = '', style }: { inr: number | null | undefined; className?: string; style?: CSSProperties }) {
  const usd = useContext(UsdContext)
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  if (!usd?.show || inr == null) return null
  return (
    <span className={`tabular-nums ${className}`} style={style}>
      {t('pricing.usd.approx', { amount: usdText(inr, usd.rate, locale) })}
    </span>
  )
}

/** Turns the dollar figures on and off, and says they are approximate. */
export function UsdSwitch({ className = '' }: { className?: string }) {
  const usd = useContext(UsdContext)
  const t = useTranslations('controller.ecom')
  if (!usd) return null
  return (
    <div className={`flex flex-col items-center gap-1 text-center text-sm text-foreground-secondary ${className}`}>
      <Toggle checked={usd.show} onChange={usd.setShow} label={t('pricing.usd.switch')} id="pricing-usd" size="sm" />
      <p className="text-xs text-foreground-muted">{t('pricing.usd.note')}</p>
    </div>
  )
}
