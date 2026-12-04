'use client'

import { useEffect, useMemo, useState } from 'react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import AdminSelect from '@/components/admin/AdminSelect'
import { defaultChoices, KIND_LABEL, matchRequirements, unresolvedItems, type SetupChoice, type SetupChoices, type SetupItem } from '@controller/lib/outreach/workflows/template-match'
import type { TemplateRequirement } from '@controller/lib/outreach/workflows/templates'
import { EMPTY_OPTIONS, WF_API, type Options } from './types'

interface Props {
  template: { key: string; name: string; requirements: TemplateRequirement[] }
  /** Agent slugs that can be created from the library. */
  libraryAgents: string[]
  /** The name for the new draft. */
  name: string
  onCreated: (workflowId: string) => void
  onCancel: () => void
}

type State = 'loading' | 'ready' | 'error'

/**
 * The step between "Create from template" and the draft: each thing the sample needs (agents, lists, WhatsApp templates,
 * secrets, workflows) is matched to what exists here, replaced by a pick, created from the agent library, or explicitly
 * left. The draft is made only when nothing is open; a left one is marked in the draft. Secrets show by name only.
 */
export default function TemplateSetup({ template, libraryAgents, name, onCreated, onCancel }: Props) {
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const [state, setState] = useState<State>('loading')
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [secrets, setSecrets] = useState<string[]>([])
  const [choices, setChoices] = useState<SetupChoices>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    Promise.all([api<Options>(`${WF_API}/options`), api<{ secrets: string[] }>(`${WF_API}/secrets`)]).then(([o, s]) => {
      if (!live) return
      if (!o.ok) {
        setError(o.data.error || 'Could not load what this installation has')
        return setState('error')
      }
      const opts = { ...EMPTY_OPTIONS, ...o.data }
      const names = s.ok ? s.data.secrets ?? [] : []
      setOptions(opts)
      setSecrets(names)
      setChoices(defaultChoices(matchRequirements(template.requirements, source(opts, names, libraryAgents))))
      setState('ready')
    })
    return () => {
      live = false
    }
  }, [template.key]) // eslint-disable-line react-hooks/exhaustive-deps -- load once per template; the parent passes fresh objects every render

  const items = useMemo(() => matchRequirements(template.requirements, source(options, secrets, libraryAgents)), [template.requirements, options, secrets, libraryAgents])
  const open = unresolvedItems(items, choices)
  const left = items.filter(i => choices[i.key]?.leave)

  const choose = (key: string, c: SetupChoice | null) =>
    setChoices(prev => {
      const next = { ...prev }
      if (c) next[key] = c
      else delete next[key]
      return next
    })

  async function create() {
    setBusy(true)
    setError(null)
    const { ok, data } = await api<{ workflow: { id: string } }>(`${WF_API}/templates`, { method: 'POST', json: { key: template.key, name: name.trim() || undefined, choices } })
    setBusy(false)
    if (!ok) return setError(data.error || 'Could not create the workflow')
    toast.success(left.length ? `Created, ${left.length} left to set up` : 'Created as a draft')
    onCreated(data.workflow.id)
  }

  if (state === 'loading') return <div className="h-24 animate-pulse rounded-lg border border-border-default bg-surface-elevated" />

  return (
    <div className="space-y-3" data-testid="template-setup">
      <p className="text-sm font-medium text-foreground">Set up &ldquo;{template.name}&rdquo;</p>
      <p className="text-xs text-foreground-muted">This sample needs the following from here. What already exists is matched by name; pick another, create the agent from the library, or leave it for later (its step is marked in the draft).</p>
      {state === 'error' && error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <ul className="divide-y divide-border-default rounded-lg border border-border-default">
        {items.map(i => (
          <Row key={i.key} item={i} choice={choices[i.key]} onChoose={c => choose(i.key, c)} />
        ))}
      </ul>
      <p className="text-xs text-foreground-muted" role="status">
        {open.length ? `${open.length} still to resolve: ${open.map(o => o.name).join(', ')}.` : left.length ? `Everything is resolved; ${left.length} left unconfigured.` : 'Everything is resolved.'}
      </p>
      {state === 'ready' && error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className={btnPrimary} disabled={!canWrite || busy || state !== 'ready' || open.length > 0} onClick={create}>
          {busy ? 'Creating…' : 'Create workflow'}
        </button>
        <button type="button" className={btnGhost} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}

function source(o: Options, secrets: string[], libraryAgents: string[]) {
  return {
    agents: o.agents,
    lists: o.lists,
    workflows: (o.workflows ?? []).map(w => ({ id: w.id, name: w.name })),
    whatsappTemplates: o.whatsappTemplates,
    smsTemplates: o.smsTemplates,
    secrets,
    libraryAgents,
  }
}

function statusOf(item: SetupItem, c: SetupChoice | undefined): { label: string; tone: 'green' | 'amber' | 'red' | 'blue' } {
  if (c?.leave) return { label: 'Left unconfigured', tone: 'amber' }
  if (c?.create) return { label: 'Will be created', tone: 'blue' }
  if (item.kind === 'secret') return item.matched ? { label: 'Set', tone: 'green' } : { label: 'Missing', tone: 'red' }
  if (c?.use) return { label: c.use === item.matched ? 'Matched' : 'Replaced', tone: 'green' }
  return { label: 'Missing', tone: 'red' }
}

function Row({ item, choice, onChoose }: { item: SetupItem; choice: SetupChoice | undefined; onChoose: (c: SetupChoice | null) => void }) {
  const st = statusOf(item, choice)
  const noLibrary = item.kind === 'agent' && !item.matched && !item.canCreate
  return (
    <li className="space-y-2 p-3 text-sm" data-testid={`req-${item.key}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate">
          <span className="text-xs text-foreground-muted">{KIND_LABEL[item.kind]}</span> <span className="font-medium text-foreground">{item.name}</span>
        </span>
        <Badge tone={st.tone}>{st.label}</Badge>
      </div>
      {item.kind === 'secret' ? (
        !item.matched && !choice?.leave && <p className="text-xs text-foreground-muted">Not set on this platform. Add {item.name} to the workflow secrets, or leave it for now. Only names are shown here, never values.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <AdminSelect
            ariaLabel={`${KIND_LABEL[item.kind]} for ${item.name}`}
            className="sm:w-72"
            sm
            value={choice?.use ?? ''}
            placeholder={item.options.length ? 'Pick one…' : 'Nothing to pick from'}
            options={item.options}
            onChange={v => onChoose(v ? { use: v } : null)}
          />
          {item.canCreate && (
            <button type="button" className={btnGhost} aria-pressed={!!choice?.create} onClick={() => onChoose(choice?.create ? null : { create: true })}>
              {choice?.create ? 'Do not create' : 'Create from library'}
            </button>
          )}
        </div>
      )}
      {noLibrary && <p className="text-xs text-foreground-muted">There is no library entry for this agent here, so pick an existing agent.</p>}
      {!(item.kind !== 'secret' && item.matched && choice?.use === item.matched) && !(item.kind === 'secret' && item.matched) && (
        <button type="button" className={`${btnGhost} !h-7 text-xs`} aria-pressed={!!choice?.leave} onClick={() => onChoose(choice?.leave ? null : { leave: true })}>
          {choice?.leave ? 'Resolve it instead' : 'Leave unconfigured'}
        </button>
      )}
    </li>
  )
}
