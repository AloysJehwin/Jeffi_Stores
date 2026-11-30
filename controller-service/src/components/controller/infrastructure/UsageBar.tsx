import { share, usageTone } from './format'

const BAR = { green: 'bg-green-500', amber: 'bg-amber-500', red: 'bg-red-500', muted: 'bg-border-secondary', blue: 'bg-accent-500' } as const
const TEXT = { green: 'text-foreground-muted', amber: 'text-amber-700 dark:text-amber-400', red: 'text-red-600 dark:text-red-400', muted: 'text-foreground-muted', blue: 'text-foreground-muted' } as const

/** A thin meter with its numbers under it; empty when the share is unknown. Spans only, so it sits inside a Field. */
export default function UsageBar({ part, whole, label, title }: { part: number | null; whole: number | null; label: string; title?: string }) {
  const f = share(part, whole)
  const tone = usageTone(f)
  return (
    <span className="block min-w-[7rem]" title={title}>
      <span
        className="block h-1.5 w-full overflow-hidden rounded-full bg-surface-secondary"
        role="meter"
        aria-label={title ?? label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={f == null ? undefined : Math.round(f * 100)}
      >
        {f != null && <span className={`block h-full rounded-full ${BAR[tone]}`} style={{ width: `${Math.max(2, f * 100)}%` }} />}
      </span>
      <span className={`mt-1 block text-[11px] tabular-nums ${TEXT[tone]}`}>{label}</span>
    </span>
  )
}
