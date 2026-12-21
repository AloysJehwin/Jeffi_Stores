'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { NumberInput, TextInput } from '@/components/admin/kit'
import { STATUS_CATEGORIES } from '@/lib/tasks/types'
import { MAX_STATUSES, STATUS_COLOURS, wipOk, type DraftStatus } from './workflow-logic'

// The ordered status list: name, category, WIP limit and colour, with up/down/remove and an add button.

const iconBtn = 'control-sm control-icon relative hit-44 text-foreground-muted hover:bg-surface-secondary hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500'
const cols = 'md:grid-cols-[minmax(0,1fr)_9rem_6rem_9rem_auto]'

export interface WorkflowStatusesProps {
  statuses: DraftStatus[]
  nameOf: (s: DraftStatus) => string
  onChange: (id: string, patch: Partial<Pick<DraftStatus, 'name' | 'category' | 'wip' | 'color'>>) => void
  onMove: (index: number, by: -1 | 1) => void
  onRemove: (id: string) => void
  onAdd: () => void
  /** A status just added: its name field takes focus. */
  focusId?: string | null
}

export default function WorkflowStatuses({ statuses, nameOf, onChange, onMove, onRemove, onAdd, focusId }: WorkflowStatusesProps) {
  const t = useTranslations('admin.tasks')
  const refs = useRef(new Map<string, HTMLElement | null>())
  const refocus = useRef<string | null>(null)

  useEffect(() => {
    if (focusId) refs.current.get(`${focusId}:name`)?.focus()
  }, [focusId])

  // After a move the focus stays on the moved row's arrow, or its other arrow at an end.
  useEffect(() => {
    const want = refocus.current
    if (!want) return
    refocus.current = null
    const [id, dir] = want.split('|')
    const same = refs.current.get(`${id}:${dir}`) as HTMLButtonElement | undefined
    const other = refs.current.get(`${id}:${dir === 'up' ? 'down' : 'up'}`)
    ;(same && !same.disabled ? same : other)?.focus()
  }, [statuses])

  const move = (i: number, dir: 'up' | 'down') => {
    refocus.current = `${statuses[i].id}|${dir}`
    onMove(i, dir === 'up' ? -1 : 1)
  }
  const ref = (key: string) => (el: HTMLElement | null) => {
    refs.current.set(key, el)
  }
  const colourOptions = (current: string | null) => [
    { value: '', label: t('settings.workflow.colourNone') },
    ...STATUS_COLOURS.map(c => ({ value: c.value, label: t(`settings.workflow.colours.${c.id}`) })),
    ...(current && !STATUS_COLOURS.some(c => c.value === current) ? [{ value: current, label: current }] : []),
  ]

  return (
    <div className="space-y-2">
      <div className={`hidden gap-2 px-3 text-xs font-medium text-foreground-secondary md:grid ${cols}`} aria-hidden>
        <span>{t('settings.workflow.columns.name')}</span>
        <span>{t('settings.workflow.columns.category')}</span>
        <span>{t('settings.workflow.columns.wip')}</span>
        <span>{t('settings.workflow.columns.colour')}</span>
        <span />
      </div>
      <ol className="divide-y divide-border-default rounded-lg border border-border-default">
        {statuses.map((s, i) => {
          const name = nameOf(s)
          return (
            <li key={s.id} className={`grid grid-cols-1 gap-2 px-3 py-2 md:items-center ${cols}`}>
              <div className="flex min-w-0 items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-full border border-border-default" style={{ background: s.color ?? 'transparent' }} aria-hidden />
                <TextInput
                  ref={ref(`${s.id}:name`)}
                  value={s.name}
                  maxLength={60}
                  aria-label={t('settings.workflow.nameAria', { n: i + 1 })}
                  placeholder={s.key ? t(`status.${s.key}`) : t('settings.workflow.namePlaceholder')}
                  onChange={e => onChange(s.id, { name: e.target.value })}
                  aria-invalid={!s.key && !s.name.trim() ? true : undefined}
                />
                {s.key && (
                  <span title={t('settings.workflow.builtInHint')} className="shrink-0 rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-foreground-muted">
                    {t('settings.workflow.builtIn')}
                  </span>
                )}
              </div>
              <AdminSelect
                ariaLabel={t('settings.workflow.categoryAria', { name })}
                value={s.category}
                onChange={v => onChange(s.id, { category: v as DraftStatus['category'] })}
                options={STATUS_CATEGORIES.map(c => ({ value: c, label: t(`settings.workflow.categories.${c}`) }))}
              />
              <NumberInput
                min={1}
                max={999}
                step={1}
                value={s.wip}
                placeholder={t('settings.workflow.wipNone')}
                aria-label={t('settings.workflow.wipAria', { name })}
                aria-invalid={!wipOk(s.wip) || undefined}
                onChange={e => onChange(s.id, { wip: e.target.value })}
              />
              <AdminSelect ariaLabel={t('settings.workflow.colourAria', { name })} value={s.color ?? ''} onChange={v => onChange(s.id, { color: v || null })} options={colourOptions(s.color)} />
              <div className="flex items-center justify-end gap-0.5">
                <button type="button" ref={ref(`${s.id}:up`)} disabled={i === 0} onClick={() => move(i, 'up')} aria-label={t('settings.workflow.up', { name })} title={t('settings.workflow.up', { name })} className={iconBtn}>
                  <ArrowUp className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" ref={ref(`${s.id}:down`)} disabled={i === statuses.length - 1} onClick={() => move(i, 'down')} aria-label={t('settings.workflow.down', { name })} title={t('settings.workflow.down', { name })} className={iconBtn}>
                  <ArrowDown className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" onClick={() => onRemove(s.id)} disabled={statuses.length <= 2} aria-label={t('settings.workflow.remove', { name })} title={t('settings.workflow.remove', { name })} className={`${iconBtn} hover:text-red-600`}>
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </li>
          )
        })}
      </ol>
      <button type="button" onClick={onAdd} disabled={statuses.length >= MAX_STATUSES} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent-600 hover:underline disabled:opacity-50 disabled:no-underline">
        <Plus className="h-4 w-4" aria-hidden />
        {t('settings.workflow.add')}
      </button>
    </div>
  )
}
