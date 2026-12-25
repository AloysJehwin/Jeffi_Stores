'use client'

import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'

/** How much of the coming year a licence still covers: fills on arrival, gold inside the reminder window, burgundy once lapsed. */
export default function ExpiryMeter({ left, soon, lapsed }: { left: number; soon: number; lapsed: boolean }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const days = Math.max(0, Math.min(left, 365))
  const share = lapsed ? 1 : Math.max(0.03, days / 365)
  const fill = lapsed ? 'var(--org-burgundy)' : left <= soon ? 'var(--org-gold)' : 'var(--org-sage-deep)'
  const label = lapsed ? t('licences.meter.lapsed') : left > 365 ? t('licences.meter.overYear') : t('licences.meter.daysLeft', { count: days })
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
      <div role="meter" aria-valuemin={0} aria-valuemax={365} aria-valuenow={lapsed ? 0 : days} aria-label={label} className="org-sand h-1.5 min-w-[8rem] flex-1 overflow-hidden rounded-full">
        <motion.div
          className="h-full origin-left rtl:origin-right rounded-full"
          style={{ width: `${share * 100}%`, background: fill }}
          initial={reduce ? false : { scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.9, delay: 0.2, ease: [0.2, 0.7, 0.2, 1] }}
        />
      </div>
      <span className="text-xs tabular-nums text-foreground-muted">{label}</span>
    </div>
  )
}
