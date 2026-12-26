'use client'

import { useRef, useState } from 'react'
import { Info } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Kpi } from '@/components/admin/kit/core'
import Popover from '@/components/ui/Popover'

/** ⓘ beside a KPI: how it is measured and how to improve it. Opens on click, so it works on touch screens too. */
export default function MetricInfo({ label, measured, improve }: { label: string; measured: string; improve: string }) {
  const t = useTranslations('controller.workflows.kpis.info')
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={t('button', { label })}
        aria-expanded={open}
        onClick={e => {
          e.preventDefault()
          e.stopPropagation()
          setOpen(o => !o)
        }}
        className="inline-flex rounded-full text-foreground-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
      >
        <Info aria-hidden className="h-4 w-4" />
      </button>
      <Popover
        open={open}
        anchor={ref}
        placement="bottom-end"
        onDismiss={() => setOpen(false)}
        role="dialog"
        aria-label={label}
        className="w-72 max-w-[calc(100vw-16px)] rounded-xl border border-border-default bg-surface-elevated p-3 text-start text-xs shadow-2xl"
      >
        <p className="font-semibold text-foreground">{t('measured')}</p>
        <p className="mt-0.5 text-foreground-secondary">{measured}</p>
        <p className="mt-2 font-semibold text-foreground">{t('improve')}</p>
        <p className="mt-0.5 text-foreground-secondary">{improve}</p>
      </Popover>
    </>
  )
}

// i18n-keys: controller.workflows.kpis.metrics.*
/** A kit Kpi tile whose ⓘ text, and label unless one is given, come from kpis.metrics.<id>. */
export function MetricKpi({ id, label, ...rest }: { id: string; label?: string; value: string; delta?: number | null; invert?: boolean; sub?: string; highlight?: boolean }) {
  const t = useTranslations('controller.workflows.kpis.metrics')
  const name = label ?? t(`${id}.label`)
  return <Kpi label={name} icon={<MetricInfo label={name} measured={t(`${id}.measured`)} improve={t(`${id}.improve`)} />} {...rest} />
}

/** A metric's own name, for MetricKpi's `label`: an area knows a tile by it and can rename it. */
export function useMetricName() {
  const t = useTranslations('controller.workflows.kpis.metrics')
  return (id: string) => t(`${id}.label`)
}
