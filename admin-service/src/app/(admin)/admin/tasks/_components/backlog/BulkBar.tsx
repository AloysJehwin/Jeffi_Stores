'use client'

import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { PRIORITIES, type Person, type Priority, type Sprint } from '@/lib/tasks/types'
import { BACKLOG } from './backlog-logic'

const NOBODY = 'none'

export interface BulkBarProps {
  count: number
  sprints: Sprint[]
  people: Person[]
  busy?: boolean
  /** null = the backlog. */
  onMove: (sprintId: string | null) => void
  onAssign: (personId: string | null) => void
  onPriority: (priority: Priority) => void
  onClear: () => void
}

/** What to do with the selected rows; each pick applies at once. */
export default function BulkBar({ count, sprints, people, busy, onMove, onAssign, onPriority, onClear }: BulkBarProps) {
  const t = useTranslations('admin.tasks')
  return (
    <div role="region" aria-label={t('backlog.bulk.label')} className="sticky bottom-3 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-accent-500/40 bg-surface-elevated p-2 shadow-lg">
      <span className="px-1 text-sm font-semibold text-foreground" aria-live="polite">
        {t('backlog.bulk.selected', { count })}
      </span>
      <div className="w-full sm:w-44">
        <AdminSelect
          sm
          ariaLabel={t('backlog.bulk.moveTo')}
          placeholder={t('backlog.bulk.moveTo')}
          value=""
          disabled={busy}
          onChange={v => onMove(v === BACKLOG ? null : v)}
          options={[{ value: BACKLOG, label: t('backlog.title') }, ...sprints.map(s => ({ value: s.id, label: s.name }))]}
        />
      </div>
      <div className="w-full sm:w-44">
        <AdminSelect
          sm
          ariaLabel={t('backlog.bulk.assign')}
          placeholder={t('backlog.bulk.assign')}
          value=""
          disabled={busy}
          onChange={v => onAssign(v === NOBODY ? null : v)}
          options={[{ value: NOBODY, label: t('people.unassigned') }, ...people.map(p => ({ value: p.id, label: p.name }))]}
        />
      </div>
      <div className="w-full sm:w-36">
        <AdminSelect
          sm
          ariaLabel={t('backlog.bulk.priority')}
          placeholder={t('backlog.bulk.priority')}
          value=""
          disabled={busy}
          onChange={v => onPriority(v as Priority)}
          options={PRIORITIES.map(p => ({ value: p, label: t(`priority.${p}`) }))}
        />
      </div>
      <button type="button" onClick={onClear} className="control-sm ms-auto gap-1 text-xs text-foreground-muted hover:text-foreground">
        <X className="h-3.5 w-3.5" aria-hidden />
        {t('backlog.bulk.clear')}
      </button>
    </div>
  )
}
