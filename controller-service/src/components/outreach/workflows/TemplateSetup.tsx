'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import AdminSelect from '@/components/admin/AdminSelect'
import { defaultChoices, KIND_LABEL, matchRequirements, unresolvedItems, type SetupChoice, type SetupChoices, type SetupItem } from '@controller/lib/outreach/workflows/template-match'
import type { TemplateRequirement } from '@controller/lib/outreach/workflows/templates'
import { EMPTY_OPTIONS, WF_API, type Options } from './types'
import { textKey } from './node-text'

// i18n-keys: controller.workflows.templateSetup.status.*
// i18n-keys: controller.workflows.templateSetup.kinds.*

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
  const t = useTranslations('controller.workflows')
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
        setError(o.data.error || t('templateSetup.loadFailed'))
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
    if (!ok) return setError(data.error || t('templateSetup.createFailed'))
    toast.success(left.length ? t('templateSetup.createdLeft', { count: left.length }) : t('templateSetup.createdDraft'))
    onCreated(data.workflow.id)
  }

  if (state === 'loading') return <div className="h-24 animate-pulse rounded-lg border border-border-default bg-surface-elevated" />

  return (
    <div className="space-y-3 break-words" data-testid="template-setup">
      <p className="text-sm font-medium text-foreground">{t('templateSetup.heading', { name: template.name })}</p>
      <p className="text-xs text-foreground-muted">{t('templateSetup.intro')}</p>
      {state === 'error' && error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <ul className="divide-y divide-border-default rounded-lg border border-border-default">
        {items.map(i => (
          <Row key={i.key} item={i} choice={choices[i.key]} onChoose={c => choose(i.key, c)} />
        ))}
      </ul>
      <p className="text-xs text-foreground-muted" role="status">
        {open.length ? t('templateSetup.stillToResolve', { count: open.length, names: open.map(o => o.name).join(', ') }) : left.length ? t('templateSetup.resolvedWithLeft', { count: left.length }) : t('templateSetup.resolved')}
      </p>
      {state === 'ready' && error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className={btnPrimary} disabled={!canWrite || busy || state !== 'ready' || open.length > 0} onClick={create}>
          {busy ? t('templateSetup.creating') : t('templateSetup.create')}
        </button>
        <button type="button" className={btnGhost} onClick={onCancel}>
          {t('templateSetup.cancel')}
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

type StatusKey = 'leftUnconfigured' | 'willBeCreated' | 'set' | 'missing' | 'matched' | 'replaced'

function statusOf(item: SetupItem, c: SetupChoice | undefined): { key: StatusKey; tone: 'green' | 'amber' | 'red' | 'blue' } {
  if (c?.leave) return { key: 'leftUnconfigured', tone: 'amber' }
  if (c?.create) return { key: 'willBeCreated', tone: 'blue' }
  if (item.kind === 'secret') return item.matched ? { key: 'set', tone: 'green' } : { key: 'missing', tone: 'red' }
  if (c?.use) return { key: c.use === item.matched ? 'matched' : 'replaced', tone: 'green' }
  return { key: 'missing', tone: 'red' }
}

function Row({ item, choice, onChoose }: { item: SetupItem; choice: SetupChoice | undefined; onChoose: (c: SetupChoice | null) => void }) {
  const t = useTranslations('controller.workflows')
  const kindKey = `templateSetup.kinds.${textKey(item.kind)}`
  const kind = t.has(kindKey) ? t(kindKey) : KIND_LABEL[item.kind]
  const st = statusOf(item, choice)
  const noLibrary = item.kind === 'agent' && !item.matched && !item.canCreate
  return (
    <li className="space-y-2 p-3 text-sm" data-testid={`req-${item.key}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate" title={item.name}>
          <span className="text-xs text-foreground-muted">{kind}</span> <span className="font-medium text-foreground">{item.name}</span>
        </span>
        <Badge tone={st.tone}>{t(`templateSetup.status.${st.key}`)}</Badge>
      </div>
      {item.kind === 'secret' ? (
        !item.matched && !choice?.leave && <p className="text-xs text-foreground-muted">{t('templateSetup.secretNotSet', { name: item.name })}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <AdminSelect
            ariaLabel={t('templateSetup.kindFor', { kind, name: item.name })}
            className="w-full min-w-0 sm:w-72"
            sm
            value={choice?.use ?? ''}
            placeholder={item.options.length ? t('templateSetup.pickOne') : t('templateSetup.nothingToPick')}
            options={item.options}
            onChange={v => onChoose(v ? { use: v } : null)}
          />
          {item.canCreate && (
            <button type="button" className={btnGhost} aria-pressed={!!choice?.create} onClick={() => onChoose(choice?.create ? null : { create: true })}>
              {choice?.create ? t('templateSetup.doNotCreate') : t('templateSetup.createFromLibrary')}
            </button>
          )}
        </div>
      )}
      {noLibrary && <p className="text-xs text-foreground-muted">{t('templateSetup.noLibraryEntry')}</p>}
      {!(item.kind !== 'secret' && item.matched && choice?.use === item.matched) && !(item.kind === 'secret' && item.matched) && (
        <button type="button" className={btnGhost} aria-pressed={!!choice?.leave} onClick={() => onChoose(choice?.leave ? null : { leave: true })}>
          {choice?.leave ? t('templateSetup.resolveInstead') : t('templateSetup.leaveUnconfigured')}
        </button>
      )}
    </li>
  )
}
