'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import type { KybItem, KybService } from '@controller/lib/kyb/requirements'
import type { KybView } from '@controller/lib/kyb/view'
import { StatTile } from '../_components/Card'
import { CountUp } from '../../_ui/motion'

const EASE = [0.2, 0.7, 0.2, 1] as const
const DONE = ['review', 'complete', 'approved']

/** How far the verification is: the parts the shown services need, the services ready, the files that passed. */
// i18n-keys: controller.ecom.business.stats.*
export default function BusinessStats({ kyb, services }: { kyb: KybView; services: KybService[] }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  // CountUp only animates a change, so the figures start at zero.
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setShown(true), 200)
    return () => clearTimeout(id)
  }, [])

  const parts = [...new Set(services.flatMap<KybItem>(s => kyb.services[s]?.required ?? []))].filter(i => kyb.items[i]?.state !== 'not_needed')
  const stats = [
    { key: 'parts', done: parts.filter(i => DONE.includes(kyb.items[i]?.state ?? '')).length, total: parts.length },
    { key: 'services', done: services.filter(s => kyb.services[s]?.ready).length, total: services.length },
    { key: 'documents', done: kyb.docs.filter(d => d.status === 'approved' || d.analysis?.verdict === 'verified').length, total: kyb.docs.length },
  ] as const

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {stats.map((s, i) => (
        <motion.div key={s.key} className="min-w-0" initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: i * 0.07, ease: EASE }}>
          <div className="ecom-lift h-full rounded-2xl [&>div]:h-full">
            <StatTile
              label={t(`business.stats.${s.key}`)}
              value={
                <>
                  <CountUp value={shown ? s.done : 0} />
                  {s.total > 0 && <span className="text-base text-foreground-muted"> / {s.total}</span>}
                  <span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-full org-sand">
                    <motion.span className="block h-full rounded-full bg-[var(--org-burgundy)]" initial={reduce ? false : { width: '0%' }}
                      animate={{ width: `${s.total ? Math.round((s.done / s.total) * 100) : 0}%` }} transition={{ duration: 0.8, delay: 0.2, ease: EASE }} />
                  </span>
                </>
              }
            />
          </div>
        </motion.div>
      ))}
    </div>
  )
}
