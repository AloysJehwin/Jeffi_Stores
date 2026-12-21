'use client'

import { Badge } from '@/components/admin/kit/core'
import { flagList } from '@controller/lib/outreach/flags'
import { FLAG_TONE } from './shared'
import { useOutreachText } from './outreach-text'

/** "Interest: Partially interested": the flags of a call or a contact, nothing when there are none. `max` folds the rest into a +N that names them on hover. */
export function FlagBadges({ flags, max }: { flags: unknown; max?: number }) {
  const text = useOutreachText()
  const list = flagList(flags).map(f => ({ ...f, label: `${text.flagName(f.name)}: ${text.flagValue(f.name, f.value)}` }))
  if (!list.length) return null
  const shown = list.slice(0, max ?? list.length)
  const rest = list.slice(shown.length)
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map(f => (
        <Badge key={f.name} tone={FLAG_TONE[f.name]?.[f.value]}>{f.label}</Badge>
      ))}
      {!!rest.length && (
        <span title={rest.map(f => f.label).join('\n')}>
          <Badge>+{rest.length}</Badge>
        </span>
      )}
    </span>
  )
}
