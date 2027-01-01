'use client'

import { useId } from 'react'
import { useLocale } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { PriceVersion } from '@/lib/catalog/price-versions-shared'

/** One price over time: it stands until it is changed, so a step at each version. A price that ended leaves a gap. */
export default function PriceSteps({ versions, format, label, now = Date.now() }: { versions: PriceVersion[]; format: (v: number) => string; label: string; now?: number }) {
  const clip = useId()
  const locale = useLocale()
  const region = useStoreConfig().region
  const values = versions.flatMap(v => (v.value == null ? [] : [v.value]))
  if (versions.length < 2 || !values.length) return null
  const low = Math.min(...values)
  const high = Math.max(...values)
  const from = new Date(versions[0].at).getTime()
  const span = Math.max(1, now - from)
  const x = (at: string) => Math.min(100, ((new Date(at).getTime() - from) / span) * 100)
  const y = (v: number) => (high === low ? 50 : 8 + (1 - (v - low) / (high - low)) * 84)
  let path = ''
  versions.forEach((v, i) => {
    if (v.value == null) return
    path += `${versions[i - 1]?.value == null ? 'M' : 'L'}${x(v.at)} ${y(v.value)}H${i + 1 < versions.length ? x(versions[i + 1].at) : 100}`
  })
  const day = (t: number) => formatDate(new Date(t), locale, { day: 'numeric', month: 'short', year: 'numeric' }, region?.timeZone)
  return (
    <div dir="ltr" role="img" aria-label={label} className="text-[11px] tabular-nums text-foreground-muted">
      <div className="flex h-32 gap-2">
        <div className="flex shrink-0 flex-col justify-between py-1 text-end">
          <span>{format(high)}</span>
          {high !== low && <span>{format(low)}</span>}
        </div>
        <div className="relative min-w-0 flex-1 border-b border-s border-border-default">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full text-accent-500" aria-hidden="true">
            <clipPath id={clip}>
              <rect width="100" height="100" />
            </clipPath>
            <path d={path} clipPath={`url(#${clip})`} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          {versions.map(
            v =>
              v.value != null && (
                <span
                  key={v.n}
                  title={`${day(new Date(v.at).getTime())}: ${format(v.value)}`}
                  className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent-500 bg-surface-elevated"
                  style={{ left: `${x(v.at)}%`, top: `${y(v.value)}%` }}
                />
              )
          )}
        </div>
      </div>
      <div className="mt-1 flex justify-between ps-10">
        <span>{day(from)}</span>
        <span>{day(now)}</span>
      </div>
    </div>
  )
}
