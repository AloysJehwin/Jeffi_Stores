'use client'

import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import { enumText } from '../ndv/enum-text'
import type { Options } from '../types'
import SearchPicker from './SearchPicker'

/** Several agents for a router or a team: chips for the chosen ones and a dropdown to add more. Stores slugs (ids when an agent has none). */
export default function AgentsField({ value, onChange, options, disabled, label }: { value: unknown; onChange: (v: string[]) => void; options: Options; disabled?: boolean; label: string }) {
  const t = useTranslations('controller.workflows')
  const selected = Array.isArray(value) ? (value as unknown[]).filter((x): x is string => typeof x === 'string') : []
  const refOf = (a: Options['agents'][number]) => a.slug ?? a.id
  const titleOf = (ref: string) => options.agents.find(a => refOf(a) === ref || a.id === ref)?.title ?? t('params.notAvailable', { value: ref })
  const pool = options.agents.filter(a => !selected.includes(refOf(a)))
  return (
    <div className="space-y-2">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map(ref => (
            <span key={ref} className="inline-flex h-control min-w-0 max-w-full items-center gap-1.5 rounded-lg bg-surface-secondary px-3 text-sm text-foreground">
              <span className="truncate" title={titleOf(ref)}>{titleOf(ref)}</span>
              {!disabled && (
                <button type="button" aria-label={t('params.remove', { name: titleOf(ref) })} className="shrink-0 text-foreground-muted hover:text-foreground" onClick={() => onChange(selected.filter(x => x !== ref))}>
                  <X size={14} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      {!disabled && <SearchPicker label={t('params.addTo', { label })} value="" options={pool.map(a => ({ value: refOf(a), label: a.title, hint: a.status === 'active' ? undefined : enumText(t, 'params.status', a.status) }))} onChange={v => v && onChange([...selected, v])} placeholder={t('params.addAgent')} />}
    </div>
  )
}
