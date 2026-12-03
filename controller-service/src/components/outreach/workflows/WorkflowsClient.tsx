'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Archive, Plus } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import { BASE, AUDIENCE_LABEL, NEW_AUDIENCES } from '@controller/app/(controller)/controller/workflows/shared'
import { TRIGGER_NAME, triggerOf } from './graph-utils'
import { WF_API, workflowState, type Audience, type WorkflowItem, type WorkflowTemplate } from './types'

const triggerLabel = (w: WorkflowItem) => {
  const t = w.trigger ?? triggerOf(w.draft_graph)?.type
  return t ? TRIGGER_NAME[t] ?? t : 'No trigger'
}
const countsOf = (w: WorkflowItem) => (w.runs ?? {}) as NonNullable<WorkflowItem['runs']>

/** The Workflows tab: a card per workflow with its trigger, audience, status, run counts and an Activate/Pause switch. */
export default function WorkflowsClient() {
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const router = useRouter()
  const [rows, setRows] = useState<WorkflowItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [templates, setTemplates] = useState<WorkflowTemplate[]>([])
  const [pick, setPick] = useState<string>('')
  const [name, setName] = useState('')
  const [audience, setAudience] = useState<Audience>('lead')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { ok, data } = await api<{ workflows: WorkflowItem[] }>(WF_API)
    if (!ok) return setError(data.error || 'Could not load the workflows')
    setError(null)
    setRows(data.workflows.filter(w => !w.archived_at && (!w.scope || w.scope === 'outreach')))
  }, [])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    if (!creating || templates.length) return
    // Shopper templates are not offered: shopper workflows belong to each store's admin panel.
    api<{ templates: WorkflowTemplate[] }>(`${WF_API}/templates`).then(({ ok, data }) => ok && setTemplates(data.templates.filter(t => t.audience !== 'shopper')))
  }, [creating, templates.length])

  async function toggle(w: WorkflowItem, on: boolean) {
    setBusy(w.id)
    const { ok, data } = await api(`${WF_API}/${w.id}/status`, { method: 'POST', json: { status: on ? 'active' : 'paused' } })
    setBusy(null)
    if (!ok) return toast.error(data.error || 'Could not change the status')
    toast.success(on ? `${w.name} is active` : `${w.name} paused`)
    load()
  }

  async function archive(w: WorkflowItem) {
    const { ok, data } = await api(`${WF_API}/${w.id}`, { method: 'DELETE' })
    setConfirming(null)
    if (!ok) return toast.error(data.error || 'Could not archive')
    toast.success('Workflow archived')
    load()
  }

  async function create() {
    setBusy('new')
    const tpl = templates.find(t => t.key === pick)
    const { ok, data } = await api<{ workflow: { id: string } }>(WF_API, { method: 'POST', json: { name: name.trim(), ...(tpl ? { templateKey: tpl.key, audience: tpl.audience } : { audience }) } })
    setBusy(null)
    if (!ok) return toast.error(data.error || 'Could not create the workflow')
    router.push(`${BASE}/${data.workflow.id}`)
  }

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!rows) return <div className="h-48 animate-pulse rounded-xl border border-border-default bg-surface-elevated" />

  return (
    <div className="space-y-5">
      <Card
        title="Workflows"
        hint="Build what happens to a contact, step by step. Any number of workflows can be active at once."
        action={canWrite ? <span className="hidden md:inline-flex"><IconButton icon={Plus} label="New workflow" onClick={() => setCreating(c => !c)} /></span> : undefined}
      >
        {creating ? (
          <div className="space-y-3" data-testid="new-workflow">
            <label className="block space-y-1 text-xs text-foreground-muted">
              Name
              <input aria-label="Workflow name" className={`${inputCls} sm:w-96`} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. WhatsApp intro for new leads" />
            </label>
            {!pick && (
              <label className="block space-y-1 text-xs text-foreground-muted">
                Who is it for?
                <AdminSelect ariaLabel="Audience" className="sm:w-48" value={audience} onChange={v => setAudience(v as Audience)} options={NEW_AUDIENCES.map(a => ({ value: a.value, label: a.label }))} />
              </label>
            )}
            <div role="radiogroup" aria-label="Starting point" className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {[{ key: '', name: 'Blank', description: 'Start with just a trigger.', audience: null }, ...templates].map(t => (
                <button
                  key={t.key}
                  type="button"
                  role="radio"
                  aria-checked={pick === t.key}
                  onClick={() => setPick(t.key)}
                  className={`rounded-lg border p-3 text-left text-sm ${pick === t.key ? 'border-accent-500 bg-surface-secondary' : 'border-border-default hover:bg-surface-secondary'}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">{t.name}</span>
                    {t.audience && <Badge>{AUDIENCE_LABEL[t.audience] ?? t.audience}</Badge>}
                  </span>
                  <span className="mt-1 block text-xs text-foreground-muted">{t.description}</span>
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button type="button" className={btnPrimary} disabled={!name.trim() || busy === 'new'} onClick={create}>
                {busy === 'new' ? 'Creating…' : 'Create workflow'}
              </button>
              <button type="button" className={btnGhost} onClick={() => setCreating(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          !rows.length && <p className="text-sm text-foreground-muted">No workflows yet. Create one from a template or from scratch.</p>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {rows.map(w => {
          const c = countsOf(w)
          // The list API sends `published` (it does not send the version id).
          const published = w.published ?? !!w.current_version_id
          return (
            <section key={w.id} className="min-w-0 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5" data-testid={`workflow-${w.id}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={`${BASE}/${w.id}`} title={w.name} className="block truncate text-sm font-semibold text-foreground hover:underline">
                    {w.name}
                  </Link>
                  <p className="mt-0.5 text-xs text-foreground-muted">
                    {triggerLabel(w)} · {AUDIENCE_LABEL[w.audience ?? 'lead'] ?? w.audience}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {(() => {
                    const st = workflowState(w.status, published)
                    return <Badge tone={st.tone}>{st.label}</Badge>
                  })()}
                  {canWrite &&
                    (confirming === w.id ? (
                      <button type="button" className={`${btnGhost} !h-7 text-xs`} onClick={() => archive(w)}>
                        Confirm archive
                      </button>
                    ) : (
                      <IconButton icon={Archive} label="Archive" size="sm" onClick={() => setConfirming(w.id)} />
                    ))}
                </div>
              </div>
              <dl className="mt-4 grid grid-cols-4 gap-2 text-center">
                {([['Open', c.running], ['Waiting', c.waiting], ['Done', c.completed], ['Failed', c.failed]] as const).map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-surface-secondary px-2 py-1.5">
                    <dd className="text-sm font-semibold text-foreground">{v ?? 0}</dd>
                    <dt className="text-[11px] text-foreground-muted">{k}</dt>
                  </div>
                ))}
              </dl>
              <div className="mt-4 flex items-center justify-between gap-3">
                <Toggle
                  label="Active"
                  checked={w.status === 'active'}
                  disabled={!canWrite || busy === w.id || (!published && w.status !== 'active')}
                  onChange={on => toggle(w, on)}
                />
                {!published && <span className="text-xs text-foreground-muted">Publish it to activate</span>}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
