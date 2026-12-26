'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { Archive, Copy, Download, Pencil, Plus, RotateCcw } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { badgeCls } from '@/components/admin/kit/tones'
import { FileButton, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { Card } from '@/components/admin/kit/layout'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import { BASE } from '@controller/app/(controller)/controller/workflows/shared'
import type { TemplateRequirement } from '@controller/lib/outreach/workflows/templates'
import { TRIGGER_NAME, triggerOf } from './graph-utils'
import TemplateSetup from './TemplateSetup'
import { WF_API, workflowState, type WorkflowItem, type WorkflowTemplate } from './types'

const triggerType = (w: WorkflowItem) => w.trigger ?? triggerOf(w.draft_graph)?.type
// workflowState()'s English label to its message.
const STATE_KEY: Record<string, string> = { Draft: 'draft', Active: 'active', Paused: 'paused', 'Not active': 'notActive' }
// i18n-keys: controller.workflows.list.state.*
// i18n-keys: controller.workflows.list.triggers.*
// i18n-keys: controller.workflows.list.kinds.*
interface ImportNotice {
  id: string
  name: string
  unresolved: { kind: string; name: string; nodeId: string | null; field: string }[]
}
/** The list API also sends the labels (store.ts WorkflowSummary). */
type ListItem = WorkflowItem & { tags?: string[]; folder?: string | null }
type PickTemplate = WorkflowTemplate & { category?: string; requirements?: TemplateRequirement[] }
interface Facets {
  tags: string[]
  folders: string[]
}
const NO_FOLDER = '__none'
const countsOf = (w: WorkflowItem) => (w.runs ?? {}) as NonNullable<WorkflowItem['runs']>
/** The templates in a category whose name, description or category has the search text. */
export function filterTemplates<T extends { name: string; description: string; category?: string }>(all: T[], category: string, q: string): T[] {
  const needle = q.trim().toLowerCase()
  return all.filter(t => (!category || t.category === category) && (!needle || `${t.name} ${t.description} ${t.category ?? ''}`.toLowerCase().includes(needle)))
}

/** The Workflows tab: a card per workflow with its trigger, status, run counts and an Activate/Pause switch. */
export default function WorkflowsClient() {
  const tx = useTranslations('controller.workflows.list')
  const tk = useTranslations('admin.kit')
  const fmt = createFormatters(useLocale())
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const router = useRouter()
  const [rows, setRows] = useState<ListItem[] | null>(null)
  const [facets, setFacets] = useState<Facets>({ tags: [], folders: [] })
  const [view, setView] = useState<'live' | 'archived'>('live')
  const [q, setQ] = useState('')
  const [tagFilter, setTagFilter] = useState<string[]>([])
  const [folderFilter, setFolderFilter] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draftTags, setDraftTags] = useState('')
  const [draftFolder, setDraftFolder] = useState('')
  const [libraryAgents, setLibraryAgents] = useState<string[]>([])
  const [setup, setSetup] = useState<PickTemplate | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [templates, setTemplates] = useState<PickTemplate[]>([])
  const [pick, setPick] = useState<string>('')
  const [tplCat, setTplCat] = useState('')
  const [tplQ, setTplQ] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [imported, setImported] = useState<ImportNotice | null>(null)
  const [loading, setLoading] = useState(false)
  // Only the latest list lands: a fast second filter change never shows the first one's rows.
  const seq = useRef(0)
  const fileRef = useRef<HTMLInputElement>(null)
  const word = (key: string, fallback: string) => (tx.has(key) ? tx(key) : fallback)
  const triggerLabel = (w: WorkflowItem) => {
    const type = triggerType(w)
    return type ? word(`triggers.${type}`, TRIGGER_NAME[type] ?? type) : tx('noTrigger')
  }

  const load = useCallback(async () => {
    const sp = new URLSearchParams()
    if (view === 'archived') sp.set('archived', '1')
    for (const t of tagFilter) sp.append('tag', t)
    if (folderFilter) sp.set('folder', folderFilter === NO_FOLDER ? '' : folderFilter)
    if (q.trim()) sp.set('q', q.trim())
    const qs = sp.toString()
    const id = ++seq.current
    setLoading(true)
    const { ok, data } = await api<{ workflows: ListItem[]; facets?: Facets }>(qs ? `${WF_API}?${qs}` : WF_API)
    if (id !== seq.current) return
    setLoading(false)
    if (!ok) return setError(data.error || tx('toast.loadFailed'))
    setError(null)
    if (data.facets) setFacets(data.facets)
    setRows(data.workflows.filter(w => (view === 'archived' ? !!w.archived_at : !w.archived_at) && (!w.scope || w.scope === 'outreach')))
  }, [view, tagFilter, folderFilter, q, tx])
  useEffect(() => {
    // Typing in the search box waits a moment; the other filters load at once.
    const t = setTimeout(() => void load(), q ? 250 : 0)
    return () => clearTimeout(t)
  }, [load, q])
  useEffect(() => {
    if (!creating || templates.length) return
    api<{ templates: PickTemplate[]; libraryAgents?: string[] }>(`${WF_API}/templates`).then(({ ok, data }) => {
      if (!ok) return
      setTemplates(data.templates)
      setLibraryAgents(data.libraryAgents ?? [])
    })
  }, [creating, templates.length])

  async function toggle(w: WorkflowItem, on: boolean) {
    setBusy(w.id)
    const { ok, data } = await api(`${WF_API}/${w.id}/status`, { method: 'POST', json: { status: on ? 'active' : 'paused' } })
    setBusy(null)
    if (!ok) return toast.error(data.error || tx('toast.statusFailed'))
    toast.success(on ? tx('toast.isActive', { name: w.name }) : tx('toast.paused', { name: w.name }))
    load()
  }

  async function archive(w: WorkflowItem) {
    const { ok, data } = await api(`${WF_API}/${w.id}`, { method: 'DELETE' })
    setConfirming(null)
    if (!ok) return toast.error(data.error || tx('toast.archiveFailed'))
    toast.success(tx('toast.archived'))
    load()
  }

  async function duplicate(w: WorkflowItem) {
    setBusy(w.id)
    const { ok, data } = await api<{ workflow: { id: string } }>(`${WF_API}/${w.id}/duplicate`, { method: 'POST' })
    setBusy(null)
    if (!ok) return toast.error(data.error || tx('toast.duplicateFailed'))
    toast.success(tx('toast.duplicated'))
    router.push(`${BASE}/${data.workflow.id}`)
  }

  async function importFile(file: File) {
    let json: unknown
    try {
      json = JSON.parse(await file.text())
    } catch {
      return toast.error(tx('toast.badJson'))
    }
    setBusy('import')
    const { ok, data } = await api<{ workflow: { id: string; name: string }; unresolved: ImportNotice['unresolved'] }>(`${WF_API}/import`, { method: 'POST', json })
    setBusy(null)
    if (!ok) return toast.error(data.error || tx('toast.importFailed'))
    if (!data.unresolved?.length) {
      toast.success(tx('toast.imported'))
      return router.push(`${BASE}/${data.workflow.id}`)
    }
    setImported({ id: data.workflow.id, name: data.workflow.name, unresolved: data.unresolved })
    load()
  }

  async function restore(w: WorkflowItem) {
    setBusy(w.id)
    const { ok, data } = await api(`${WF_API}/${w.id}/restore`, { method: 'POST' })
    setBusy(null)
    if (!ok) return toast.error(data.error || tx('toast.restoreFailed'))
    toast.success(tx('toast.restored', { name: w.name }))
    load()
  }

  function startEdit(w: ListItem) {
    setEditing(w.id)
    setDraftTags((w.tags ?? []).join(', '))
    setDraftFolder(w.folder ?? '')
  }

  async function saveLabels(w: ListItem) {
    setBusy(w.id)
    const { ok, data } = await api(WF_API, { method: 'PATCH', json: { id: w.id, tags: draftTags.split(',').map(t => t.trim()).filter(Boolean), folder: draftFolder.trim() || null } })
    setBusy(null)
    if (!ok) return toast.error(data.error || tx('toast.labelsFailed'))
    setEditing(null)
    load()
  }

  async function create() {
    const tpl = templates.find(t => t.key === pick)
    // A sample that needs agents, templates or secrets goes through the setup step first.
    if (tpl?.requirements?.length) return setSetup(tpl)
    setBusy('new')
    const { ok, data } = await api<{ workflow: { id: string } }>(WF_API, { method: 'POST', json: { name: name.trim(), ...(tpl ? { templateKey: tpl.key } : {}) } })
    setBusy(null)
    if (!ok) return toast.error(data.error || tx('toast.createFailed'))
    router.push(`${BASE}/${data.workflow.id}`)
  }

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!rows) return <div className="h-48 animate-pulse rounded-xl border border-border-default bg-surface-elevated" />

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Card
        title={tx('title')}
        hint={tx('hint')}
        action={
          canWrite ? (
            <span className="hidden items-center gap-1 md:inline-flex">
              <FileButton
                ref={fileRef}
                aria-label={tx('fileAria')}
                label={tx('import')}
                accept="application/json,.json"
                disabled={busy === 'import'}
                onFile={f => {
                  if (f) void importFile(f)
                  if (fileRef.current) fileRef.current.value = ''
                }}
              />
              <IconButton icon={Plus} label={tx('newWorkflow')} onClick={() => setCreating(c => !c)} />
            </span>
          ) : undefined
        }
      >
        {imported && (
          <div role="status" data-testid="import-notice" className="mb-3 space-y-2 break-words rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
            <p className="font-medium">{tx('imported', { name: imported.name })}</p>
            <ul className="list-disc ps-5 text-xs">
              {imported.unresolved.map((u, i) => (
                <li key={`${u.nodeId}-${u.field}-${i}`}>
                  {u.nodeId
                    ? tx('unresolvedStep', { kind: word(`kinds.${u.kind}`, u.kind), name: u.name, step: u.nodeId, field: u.field })
                    : tx('unresolved', { kind: word(`kinds.${u.kind}`, u.kind), name: u.name, field: u.field })}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Link href={`${BASE}/${imported.id}`} className={btnPrimary}>
                {tx('openDraft')}
              </Link>
              <button type="button" className={btnGhost} onClick={() => setImported(null)}>
                {tx('dismiss')}
              </button>
            </div>
          </div>
        )}
        {creating && setup ? (
          <TemplateSetup
            template={{ key: setup.key, name: setup.name, requirements: setup.requirements ?? [] }}
            libraryAgents={libraryAgents}
            name={name}
            onCreated={id => router.push(`${BASE}/${id}`)}
            onCancel={() => setSetup(null)}
          />
        ) : creating ? (
          <div className="space-y-3" data-testid="new-workflow">
            <label className="block space-y-1 text-xs text-foreground-muted">
              <span className="block">{tx('name')}</span>
              <TextInput aria-label={tx('nameAria')} className="sm:w-96" value={name} onChange={e => setName(e.target.value)} placeholder={tx('namePlaceholder')} />
            </label>
            {templates.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <AdminSelect
                  ariaLabel={tx('categoryAria')}
                  className="w-full min-w-0 sm:w-44"
                  sm
                  value={tplCat}
                  onChange={setTplCat}
                  options={[{ value: '', label: tx('allCategories') }, ...[...new Set(templates.map(t => t.category).filter((c): c is string => !!c))].sort().map(c => ({ value: c, label: c }))]}
                />
                <TextInput aria-label={tx('searchTemplatesAria')} type="search" className="sm:w-64" placeholder={tx('searchTemplatesPlaceholder')} value={tplQ} onChange={e => setTplQ(e.target.value)} />
              </div>
            )}
            <div role="radiogroup" aria-label={tx('startingPoint')} className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {[{ key: '', name: tx('blank'), description: tx('blankDescription') }, ...filterTemplates(templates, tplCat, tplQ)].map(t => (
                <button
                  key={t.key}
                  type="button"
                  role="radio"
                  aria-checked={pick === t.key}
                  onClick={() => setPick(t.key)}
                  className={`rounded-lg border p-3 text-start text-sm ${pick === t.key ? 'border-accent-500 bg-surface-secondary' : 'border-border-default hover:bg-surface-secondary'}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0 break-words font-medium text-foreground">{t.name}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {'category' in t && t.category && <Badge tone="blue">{t.category}</Badge>}
                    </span>
                  </span>
                  <span className="mt-1 block break-words text-xs text-foreground-muted">{t.description}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnPrimary} disabled={!name.trim() || busy === 'new'} onClick={create}>
                {busy === 'new' ? tx('creating') : tx('create')}
              </button>
              <button type="button" className={btnGhost} onClick={() => setCreating(false)}>
                {tx('cancel')}
              </button>
            </div>
          </div>
        ) : (
          !rows.length && view === 'live' && !q && !tagFilter.length && !folderFilter && (
            <p className="text-sm text-foreground-muted">
              {tx('empty')}
              {/* Creating and importing are desktop-only (the builder needs a larger screen). */}
              {canWrite && <span className="md:hidden"> {tk('layout.desktopMessage')}</span>}
            </p>
          )
        )}
      </Card>

      <div className="flex flex-wrap items-center gap-2" data-testid="list-filters">
        <SegmentedControl ariaLabel={tx('viewAria')} value={view} onChange={setView} options={[{ value: 'live', label: tx('title') }, { value: 'archived', label: tx('archiveView') }]} />
        <TextInput aria-label={tx('searchAria')} type="search" className="sm:w-64" placeholder={tx('searchPlaceholder')} value={q} onChange={e => setQ(e.target.value)} />
        {(facets.folders.length > 0 || folderFilter) && (
          <AdminSelect
            ariaLabel={tx('folder')}
            className="w-full min-w-0 sm:w-44"
            sm
            value={folderFilter}
            onChange={setFolderFilter}
            options={[{ value: '', label: tx('allFolders') }, { value: NO_FOLDER, label: tx('noFolder') }, ...facets.folders.map(f => ({ value: f, label: f }))]}
          />
        )}
        {facets.tags.map(t => (
          <button
            key={t}
            type="button"
            aria-pressed={tagFilter.includes(t)}
            title={t}
            onClick={() => setTagFilter(cur => (cur.includes(t) ? cur.filter(x => x !== t) : [...cur, t]))}
            className={`h-control max-w-full truncate rounded-lg border px-3 text-sm ${tagFilter.includes(t) ? 'border-accent-500 bg-surface-secondary text-foreground' : 'border-border-default text-foreground-muted hover:bg-surface-secondary'}`}
          >
            {t}
          </button>
        ))}
      </div>
      {!rows.length && (view === 'archived' || q || tagFilter.length > 0 || folderFilter) && <p className="text-sm text-foreground-muted">{view === 'archived' ? tx('archiveEmpty') : tx('noMatch')}</p>}

      <ListBusy nav={false} busy={loading}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {rows.map(w => {
            const c = countsOf(w)
            // The list API sends `published` (it does not send the version id).
            const published = w.published ?? !!w.current_version_id
            return (
              <section key={w.id} className="min-w-0 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5" data-testid={`workflow-${w.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-40">
                    <Link href={`${BASE}/${w.id}`} title={w.name} className="block truncate text-sm font-semibold text-foreground hover:underline">
                      {w.name}
                    </Link>
                    <p className="mt-0.5 break-words text-xs text-foreground-muted">
                      {triggerLabel(w)}
                      {w.folder ? ` · ${w.folder}` : ''}
                    </p>
                    {!!w.tags?.length && (
                      <div className="mt-1.5 flex flex-wrap gap-1" data-testid={`tags-${w.id}`}>
                        {w.tags.map(t => (
                          <span key={t} className={`${badgeCls()} max-w-full truncate`} title={t}>{t}</span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-2">
                    {(() => {
                      const st = workflowState(w.status, published)
                      return <Badge tone={st.tone}>{word(`state.${STATE_KEY[st.label]}`, st.label)}</Badge>
                    })()}
                    <IconButton icon={Download} label={tx('export')} onClick={() => window.location.assign(`${WF_API}/${w.id}/export`)} />
                    {canWrite && view === 'live' && <IconButton icon={Pencil} label={tx('tagsAndFolder')} onClick={() => (editing === w.id ? setEditing(null) : startEdit(w))} />}
                    {canWrite && view === 'live' && <IconButton icon={Copy} label={tx('duplicate')} disabled={busy === w.id} onClick={() => void duplicate(w)} />}
                    {canWrite && view === 'archived' && <IconButton icon={RotateCcw} label={tx('restore')} disabled={busy === w.id} onClick={() => void restore(w)} />}
                    {canWrite &&
                      view === 'live' &&
                      (confirming === w.id ? (
                        <button type="button" className={btnGhost} onClick={() => archive(w)}>
                          {tx('confirmArchive')}
                        </button>
                      ) : (
                        <IconButton icon={Archive} label={tx('archive')} onClick={() => setConfirming(w.id)} />
                      ))}
                  </div>
                </div>
                {editing === w.id && (
                  <div className="mt-3 space-y-2" data-testid={`labels-${w.id}`}>
                    <label className="block space-y-1 text-xs text-foreground-muted">
                      <span className="block">{tx('tagsLabel')}</span>
                      <TextInput aria-label={tx('tagsAria')} value={draftTags} onChange={e => setDraftTags(e.target.value)} placeholder={tx('tagsPlaceholder')} />
                    </label>
                    <label className="block space-y-1 text-xs text-foreground-muted">
                      <span className="block">{tx('folder')}</span>
                      <TextInput aria-label={tx('folderAria')} value={draftFolder} onChange={e => setDraftFolder(e.target.value)} placeholder={tx('folderPlaceholder')} />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={btnPrimary} disabled={busy === w.id} onClick={() => void saveLabels(w)}>
                        {tx('save')}
                      </button>
                      <button type="button" className={btnGhost} onClick={() => setEditing(null)}>
                        {tx('cancel')}
                      </button>
                    </div>
                  </div>
                )}
                <dl className="mt-4 grid grid-cols-4 gap-2 text-center">
                  {([[tx('columns.open'), c.running], [tx('columns.waiting'), c.waiting], [tx('columns.done'), c.completed], [tx('columns.failed'), c.failed]] as const).map(([k, v]) => (
                    <div key={k} className="min-w-0 break-words rounded-lg bg-surface-secondary px-2 py-1.5">
                      <dd className="text-sm font-semibold text-foreground">{v ?? 0}</dd>
                      <dt className="text-[11px] text-foreground-muted">{k}</dt>
                    </div>
                  ))}
                </dl>
                {view === 'archived' ? (
                  <p className="mt-4 text-xs text-foreground-muted">{tx('archivedOn', { date: w.archived_at ? fmt.date(w.archived_at, { day: 'numeric', month: 'numeric', year: 'numeric' }) : '' })}</p>
                ) : (
                <div className="mt-4 flex items-center justify-between gap-3">
                  <Toggle
                    label={tx('active')}
                    checked={w.status === 'active'}
                    disabled={!canWrite || busy === w.id || (!published && w.status !== 'active')}
                    onChange={on => toggle(w, on)}
                  />
                  {!published && <span className="text-xs text-foreground-muted">{tx('publishToActivate')}</span>}
                </div>
                )}
              </section>
            )
          })}
        </div>
      </ListBusy>
    </div>
  )
}
