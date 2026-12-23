'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import type { KpiOptions } from '@controller/lib/outreach/kpis/load'

export interface KpiFilterValues {
  workflowId: string
  versionId: string
  program: string
  agentRef: string
  owner: string
}

export const NO_FILTERS: KpiFilterValues = { workflowId: '', versionId: '', program: '', agentRef: '', owner: '' }
const NO_OPTIONS: KpiOptions = { workflows: [], versions: [], programs: [], agents: [], owners: [] }

/** Workflow, version, program, agent version and owner. `fixedWorkflow`: a workflow's own page, where the workflow is set. */
export default function KpiFilters({ value, options, onChange, fixedWorkflow }: { value: KpiFilterValues; options: KpiOptions | null; onChange: (v: KpiFilterValues) => void; fixedWorkflow?: boolean }) {
  const t = useTranslations('controller.workflows.kpis.filters')
  const o = options ?? NO_OPTIONS
  const set = (patch: Partial<KpiFilterValues>) => onChange({ ...value, ...patch })
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {!fixedWorkflow && (
        <AdminSelect
          ariaLabel={t('workflowAria')}
          className="w-60 max-w-full"
          value={value.workflowId}
          onChange={workflowId => set({ workflowId, versionId: '' })}
          options={[{ value: '', label: t('allWorkflows') }, ...o.workflows.map(w => ({ value: w.id, label: w.archived ? t('archived', { name: w.name }) : w.name }))]}
        />
      )}
      {value.workflowId && (
        <AdminSelect
          ariaLabel={t('versionAria')}
          className="w-52 max-w-full"
          value={value.versionId}
          onChange={versionId => set({ versionId })}
          options={[{ value: '', label: t('allVersions') }, ...o.versions.map(v => ({ value: v.id, label: v.note ? t('versionNote', { version: v.version, note: v.note }) : t('version', { version: v.version }) }))]}
        />
      )}
      <AdminSelect ariaLabel={t('programAria')} className="w-44 max-w-full" value={value.program} onChange={program => set({ program })} options={[{ value: '', label: t('allPrograms') }, ...o.programs.map(p => ({ value: p, label: p }))]} />
      <AdminSelect ariaLabel={t('agentAria')} className="w-60 max-w-full" value={value.agentRef} onChange={agentRef => set({ agentRef })} options={[{ value: '', label: t('allAgents') }, ...o.agents.map(a => ({ value: a, label: a }))]} />
      <AdminSelect ariaLabel={t('ownerAria')} className="w-48 max-w-full" value={value.owner} onChange={owner => set({ owner })} options={[{ value: '', label: t('allOwners') }, ...o.owners.map(w => ({ value: w.id, label: w.name }))]} />
    </div>
  )
}
