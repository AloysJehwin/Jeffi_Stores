'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Trash2, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, ConfirmDialog } from '@/components/admin/kit'
import { PRIORITIES, type BulkAction, type Person, type Sprint, type TaskProject } from '@/lib/tasks/types'
import { useProjectName, useStatusName } from '../ui'
import SearchField from '../issue/SearchField'
import { sprintChoices, statusChoices } from './list-logic'

// What to do with the selected issues; each pick applies at once (delete asks first).

const NOBODY = 'none'
const BACKLOG = 'backlog'

export interface ListBulkBarProps {
  count: number
  projects: TaskProject[]
  sprints: Sprint[]
  people: Person[]
  busy?: boolean
  onRun: (action: BulkAction, value: string | string[] | null) => void
  onClear: () => void
}

export default function ListBulkBar({ count, projects, sprints, people, busy, onRun, onClear }: ListBulkBarProps) {
  const t = useTranslations('admin.tasks')
  const statusName = useStatusName()
  const projectName = useProjectName()
  const [asking, setAsking] = useState(false)
  const loadLabels = async (q: string) => {
    const { ok, data } = await api<{ labels: string[] }>(`/api/admin/tasks/labels?q=${encodeURIComponent(q)}`)
    return ok ? (data.labels ?? []).slice(0, 12) : []
  }
  const cell = 'w-full sm:w-40'

  return (
    <div role="region" aria-label={t('backlog.bulk.label')} className="sticky bottom-3 z-20 flex flex-wrap items-center gap-2 rounded-xl border border-accent-500/40 bg-surface-elevated p-2 shadow-lg">
      <span className="px-1 text-sm font-semibold text-foreground" aria-live="polite">
        {t('backlog.bulk.selected', { count })}
      </span>
      <div className={cell}>
        <AdminSelect sm ariaLabel={t('backlog.bulk.assign')} placeholder={t('backlog.bulk.assign')} value="" disabled={busy} onChange={v => onRun('assign', v === NOBODY ? null : v)} options={[{ value: NOBODY, label: t('people.unassigned') }, ...people.map(p => ({ value: p.id, label: p.name }))]} />
      </div>
      <div className={cell}>
        <AdminSelect sm ariaLabel={t('list.bulk.status')} placeholder={t('list.bulk.status')} value="" disabled={busy} onChange={v => onRun('status', v)} options={statusChoices(projects, statusName, projectName)} />
      </div>
      <div className={cell}>
        <AdminSelect sm ariaLabel={t('backlog.bulk.priority')} placeholder={t('backlog.bulk.priority')} value="" disabled={busy} onChange={v => onRun('priority', v)} options={PRIORITIES.map(p => ({ value: p, label: t(`priority.${p}`) }))} />
      </div>
      <div className={cell}>
        <AdminSelect sm ariaLabel={t('list.bulk.sprint')} placeholder={t('list.bulk.sprint')} value="" disabled={busy} onChange={v => onRun('sprint', v === BACKLOG ? null : v)} options={[{ value: BACKLOG, label: t('list.backlog') }, ...sprintChoices(sprints, projects, projectName)]} />
      </div>
      <div className={cell}>
        <SearchField<string>
          up
          label={t('list.bulk.addLabel')}
          load={loadLabels}
          keyOf={l => l}
          render={l => <span className="truncate">{l}</span>}
          onPick={l => onRun('labels_add', [l])}
          extra={q => (q ? { key: `new:${q}`, node: <span className="truncate">{t('issue.labels.create', { label: q.slice(0, 50) })}</span>, onPick: () => onRun('labels_add', [q.slice(0, 50)]) } : null)}
          emptyText={t('issue.labels.none')}
        />
      </div>
      <div className={cell}>
        <SearchField<string> up label={t('list.bulk.removeLabel')} load={loadLabels} keyOf={l => l} render={l => <span className="truncate">{l}</span>} onPick={l => onRun('labels_remove', [l])} emptyText={t('issue.labels.none')} />
      </div>
      <button type="button" disabled={busy} onClick={() => setAsking(true)} className="control-sm gap-1 text-xs text-red-600 hover:bg-surface-secondary disabled:opacity-50">
        <Trash2 className="h-3.5 w-3.5" aria-hidden />
        {t('list.bulk.delete')}
      </button>
      <button type="button" onClick={onClear} className="control-sm ms-auto gap-1 text-xs text-foreground-muted hover:text-foreground">
        <X className="h-3.5 w-3.5" aria-hidden />
        {t('backlog.bulk.clear')}
      </button>
      <ConfirmDialog
        open={asking}
        variant="danger"
        title={t('list.bulk.deleteTitle', { count })}
        message={t('list.bulk.deleteMessage')}
        onClose={ok => {
          setAsking(false)
          if (ok) onRun('delete', null)
        }}
      />
    </div>
  )
}
