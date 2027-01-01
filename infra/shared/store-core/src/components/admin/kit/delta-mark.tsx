import { TrendingDown, TrendingUp } from 'lucide-react'
import { changeStr } from './format'

/** A change against the time before, as a share: an arrow in green or red, plain when nothing changed. `invert`: less is better. */
export function DeltaMark({ d, invert, text, title, className = 'gap-1' }: { d: number; invert?: boolean; text?: string | null; title?: string; className?: string }) {
  // What would read 0.0% is no change.
  const flat = d === 0 || (text == null && Math.abs(d) < 0.0005)
  const Icon = d > 0 ? TrendingUp : TrendingDown
  const tone = flat ? 'text-foreground-muted' : (invert ? d < 0 : d > 0) ? 'text-green-600 dark:text-green-400' : 'text-red-500'
  return (
    <span className={`inline-flex shrink-0 items-center ${className} ${tone}`} title={title}>
      {!flat && <Icon className="h-3 w-3" aria-hidden />}
      {text ?? changeStr(flat ? 0 : d * 100)}
    </span>
  )
}
