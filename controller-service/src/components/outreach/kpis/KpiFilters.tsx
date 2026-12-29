'use client'

import { useState } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Sheet } from '@/components/admin/kit/dialog'
import Toggle from '@/components/ui/Toggle'
import type { KpiOptions } from '@controller/lib/outreach/kpis/load'

export interface KpiFilterValues {
  workflowId: string
  versionId: string
  program: string
  agentRef: string
  owner: string
  /** '1': test runs and test numbers only. */
  tests: '' | '1'
}

export const NO_FILTERS: KpiFilterValues = { workflowId: '', versionId: '', program: '', agentRef: '', owner: '', tests: '' }
const NO_OPTIONS: KpiOptions = { workflows: [], versions: [], programs: [], agents: [], owners: [] }

type Key = Exclude<keyof KpiFilterValues, 'tests'>
interface Field {
  key: Key
  label: string
  all: string
  width: string
  options: { value: string; label: string }[]
}

function useFields(value: KpiFilterValues, options: KpiOptions | null, fixedWorkflow?: boolean): Field[] {
  const t = useTranslations('controller.workflows.kpis.filters')
  const o = options ?? NO_OPTIONS
  const out: Field[] = []
  if (!fixedWorkflow)
    out.push({ key: 'workflowId', label: t('workflowAria'), all: t('allWorkflows'), width: 'w-60', options: o.workflows.map(w => ({ value: w.id, label: w.archived ? t('archived', { name: w.name }) : w.name })) })
  if (value.workflowId)
    out.push({
      key: 'versionId',
      label: t('versionAria'),
      all: t('allVersions'),
      width: 'w-52',
      options: o.versions.map(v => ({ value: v.id, label: v.note ? t('versionNote', { version: v.version, note: v.note }) : t('version', { version: v.version }) })),
    })
  out.push(
    { key: 'program', label: t('programAria'), all: t('allPrograms'), width: 'w-44', options: o.programs.map(p => ({ value: p, label: p })) },
    { key: 'agentRef', label: t('agentAria'), all: t('allAgents'), width: 'w-60', options: o.agents.map(a => ({ value: a, label: a })) },
    { key: 'owner', label: t('ownerAria'), all: t('allOwners'), width: 'w-48', options: o.owners.map(w => ({ value: w.id, label: w.name })) }
  )
  return out
}

const patch = (v: KpiFilterValues, key: Key, next: string): KpiFilterValues => (key === 'workflowId' ? { ...v, workflowId: next, versionId: '' } : { ...v, [key]: next })
const same = (a: KpiFilterValues, b: KpiFilterValues) => (Object.keys(NO_FILTERS) as (keyof KpiFilterValues)[]).every(k => a[k] === b[k])

/** Filters set beyond the page's own workflow: what the phone button counts and the chips show. */
export const activeFilters = (v: KpiFilterValues, fixedWorkflow?: boolean) =>
  (['workflowId', 'versionId', 'program', 'agentRef', 'owner'] as const).filter(k => v[k] && !(fixedWorkflow && k === 'workflowId')).length + (v.tests ? 1 : 0)

/** The phones' one Filters button, with the number set; the period bar carries it. */
export function KpiFilterButton({ count, onClick }: { count: number; onClick: () => void }) {
  const t = useTranslations('admin.kit')
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={count ? t('filters.titleCount', { count }) : t('filters.title')}
      title={t('filters.title')}
      className={`control-md shrink-0 border md:hidden ${count ? 'gap-1 px-2 border-accent-500/50 bg-accent-500/5 text-accent-600' : 'control-icon border-border-default text-foreground-secondary'}`}
    >
      <SlidersHorizontal aria-hidden className="h-4 w-4" />
      {count > 0 && <span className="text-xs font-semibold tabular-nums">{count}</span>}
    </button>
  )
}

const chipCls =
  'inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border border-accent-200 bg-accent-50 px-2 py-1 text-xs text-accent-700 dark:border-accent-700 dark:bg-accent-900/20 dark:text-accent-300'

/**
 * Workflow, version, program, agent version, owner and test runs. `fixedWorkflow`: a workflow's own page, where the
 * workflow is set. From 768 px a row of selects; on phones the chips of what is set, and `sheet` opens the choices
 * from below, applied together by "Show results".
 */
export default function KpiFilters({
  value,
  options,
  onChange,
  fixedWorkflow,
  sheet = false,
  onCloseSheet,
}: {
  value: KpiFilterValues
  options: KpiOptions | null
  onChange: (v: KpiFilterValues) => void
  fixedWorkflow?: boolean
  sheet?: boolean
  onCloseSheet?: () => void
}) {
  const t = useTranslations('controller.workflows.kpis.filters')
  const tk = useTranslations('admin.kit')
  const fields = useFields(value, options, fixedWorkflow)
  const [draft, setDraft] = useState<KpiFilterValues | null>(null)
  const open = sheet && !!onCloseSheet
  // The sheet edits a copy, opened from what is set now.
  const d = open ? (draft ?? value) : value
  const draftFields = useFields(d, options, fixedWorkflow)
  const close = () => {
    setDraft(null)
    onCloseSheet?.()
  }
  const chips = [
    ...fields.flatMap(f => {
      if (!value[f.key] || (fixedWorkflow && f.key === 'workflowId')) return []
      const shown = f.options.find(o => o.value === value[f.key])?.label ?? value[f.key]
      return [{ key: f.key as string, label: f.label, text: `${f.label}: ${shown}`, clear: () => onChange(patch(value, f.key, '')) }]
    }),
    ...(value.tests ? [{ key: 'tests', label: t('tests'), text: t('tests'), clear: () => onChange({ ...value, tests: '' }) }] : []),
  ]
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-2 max-md:hidden">
        {fields.map(f => (
          <AdminSelect key={f.key} ariaLabel={f.label} className={`${f.width} max-w-full`} value={value[f.key]} onChange={v => onChange(patch(value, f.key, v))} options={[{ value: '', label: f.all }, ...f.options]} />
        ))}
        <Toggle size="sm" checked={!!value.tests} onChange={on => onChange({ ...value, tests: on ? '1' : '' })} label={t('tests')} />
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 md:hidden">
          {chips.map(c => (
            <span key={c.key} className={chipCls}>
              <span className="min-w-0 truncate">{c.text}</span>
              <button type="button" onClick={c.clear} aria-label={tk('filters.removeNamed', { label: c.label })} className="relative hit-44 shrink-0">
                <X aria-hidden className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <Sheet
        open={open}
        onClose={close}
        title={tk('filters.title')}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDraft({ ...NO_FILTERS, workflowId: fixedWorkflow ? value.workflowId : '' })}
              className="h-control whitespace-nowrap rounded-lg border border-border-secondary px-3 text-sm font-medium text-foreground-secondary transition-colors hover:bg-surface"
            >
              {tk('filters.clearAll')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!same(d, value)) onChange(d)
                close()
              }}
              className="h-control whitespace-nowrap rounded-lg bg-accent-500 px-5 text-sm font-semibold text-white transition-colors hover:bg-accent-600"
            >
              {t('showResults')}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {draftFields.map(f => (
            <div key={f.key} className="space-y-1">
              <p className="text-xs font-medium text-foreground-secondary">{f.label}</p>
              <AdminSelect ariaLabel={f.label} className="w-full" value={d[f.key]} onChange={v => setDraft(patch(d, f.key, v))} options={[{ value: '', label: f.all }, ...f.options]} />
            </div>
          ))}
          <div className="space-y-1">
            <Toggle checked={!!d.tests} onChange={on => setDraft({ ...d, tests: on ? '1' : '' })} label={t('tests')} />
            <p className="text-xs text-foreground-muted">{t('testsHint')}</p>
          </div>
        </div>
      </Sheet>
    </>
  )
}
