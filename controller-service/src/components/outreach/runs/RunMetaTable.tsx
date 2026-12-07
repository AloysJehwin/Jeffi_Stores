'use client'

import { useTranslations } from 'next-intl'

/** The key-values a "Save run data" node stored on the run. */
export default function RunMetaTable({ meta }: { meta: Record<string, string> }) {
  const tr = useTranslations('controller.workflows.runs')
  const rows = Object.entries(meta)
  if (!rows.length) return null
  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label={tr('extras.runData')}>
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="break-words text-[11px] font-medium text-foreground-muted">{k}</dt>
          <dd className="break-words text-sm text-foreground">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
