'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { RefreshCw } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, btnPrimary, Tabs } from '@/components/admin/kit/core'
import { FileButton, fieldInputCls } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import { Card } from '@/components/admin/kit/layout'
import { badgeCls } from '@/components/admin/kit/tones'
import { useActionToast } from '@/components/admin/kit/toast'
import type { OutreachList } from '@controller/lib/outreach/types'
import type { ImportSummary } from '@controller/lib/outreach/import'
import type { ListField } from '@controller/lib/outreach/list-schema'
import type { Preview, SheetCheck, SheetConnection } from '@controller/lib/outreach/list-sync'
import type { SyncSummary } from '@controller/lib/outreach/lists'
import { API, maskPhone, versionRef, type SkillSummary, type SkillVersionRow } from './shared'
import { useOutreachText } from './outreach-text'
import FindBusinesses from './FindBusinesses'

type Outcome = { name: string; new: number; updated: number; skipped: number; errors: number; total: number; writeback?: string; details: { row: number; reason: string; phone?: string }[] }
type ListRow = OutreachList & { skill_title?: string | null }
type Spec = { skillId: string | null; title: string; mode: 'contacts' | 'jobs'; fields: ListField[]; phoneField: string }
type Source = 'file' | 'sheet' | 'places'
type SheetMode = 'create' | 'mine'

const fromImport = (name: string, s: ImportSummary): Outcome => ({ name, new: s.inserted, updated: s.updated, skipped: s.duplicates ?? 0, errors: s.rejected, total: s.total, details: s.rejections })
const fromSync = (name: string, s: SyncSummary): Outcome => ({ name, new: s.new, updated: s.updated, skipped: s.skipped, errors: s.errors, total: s.total, writeback: s.writeback, details: s.details })

function Summary({ r }: { r: Outcome }) {
  const t = useTranslations('controller.console')
  return (
    <Card title={t('outreach.lists.lastRun', { name: r.name })} hint={t('outreach.lists.summary', { total: String(r.total), new: String(r.new), updated: String(r.updated), skipped: String(r.skipped), errors: String(r.errors) })}>
      {r.writeback && r.writeback !== 'ok' && r.writeback !== 'skipped' && <p className="mb-3 break-words text-sm text-amber-700 dark:text-amber-400">{t('outreach.lists.writeback', { result: r.writeback })}</p>}
      {!r.details.length ? (
        <p className="text-sm text-foreground-muted">{t('outreach.lists.noRejected')}</p>
      ) : (
        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-start text-xs text-foreground-muted border-b border-border-default [&>th]:font-medium">
                <th className="py-1.5 pe-3">{t('outreach.lists.row')}</th>
                <th className="py-1.5 pe-3">{t('outreach.lists.phone')}</th>
                <th className="py-1.5">{t('outreach.lists.reason')}</th>
              </tr>
            </thead>
            <tbody>
              {r.details.map((x, i) => (
                <tr key={`${x.row}-${i}`} className="border-t border-border-default/60">
                  <td className="py-1.5 pe-3 tabular-nums">{x.row}</td>
                  <td className="py-1.5 pe-3">{x.phone || '-'}</td>
                  <td className="py-1.5">{x.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

/** One select per field over the file's or sheet's headers; required fields are marked. */
function MappingEditor({ fields, headers, mapping, disabled, onChange }: { fields: ListField[]; headers: string[]; mapping: Record<string, string>; disabled: boolean; onChange: (m: Record<string, string>) => void }) {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('outreach.lists.matchColumns')}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {fields.map(f => (
          <label key={f.name} className="text-xs text-foreground-muted space-y-1 block">
            <span className="flex min-h-5 flex-wrap items-center gap-1.5">
              <span className="font-mono">{f.name}</span>
              {f.required && <Badge tone="blue">{t('outreach.mapping.required')}</Badge>}
            </span>
            <AdminSelect
              ariaLabel={t('outreach.mapping.columnFor', { name: f.name })}
              className="w-full"
              value={mapping[f.name] ?? ''}
              disabled={disabled}
              onChange={v => onChange({ ...mapping, [f.name]: v })}
              options={[{ value: '', label: f.required ? t('outreach.mapping.choose') : t('outreach.mapping.skip') }, ...headers.map(h => ({ value: h, label: h }))]}
            />
          </label>
        ))}
      </div>
    </div>
  )
}

function PreviewPanel({ p, fields }: { p: Preview; fields: ListField[] }) {
  const t = useTranslations('controller.console')
  const cols = fields.filter(f => p.mapping[f.name]).slice(0, 5)
  return (
    <div role="status" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="green">{t('outreach.lists.ready', { count: String(p.valid) })}</Badge>
        <Badge tone={p.invalid ? 'red' : 'muted'}>{t('outreach.lists.invalid', { count: String(p.invalid) })}</Badge>
        {!!p.existing && <Badge tone="amber">{t('outreach.lists.existing', { count: String(p.existing) })}</Badge>}
        {!!p.duplicates && <Badge tone="amber">{t('outreach.lists.repeated', { count: String(p.duplicates) })}</Badge>}
        <span className="text-xs text-foreground-muted">{t('outreach.lists.rowsRead', { count: String(p.total) })}</span>
      </div>
      {!!p.rows.length && !!cols.length && (
        <div className="overflow-x-auto max-h-64 rounded-lg border border-border-default">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-start text-foreground-muted border-b border-border-default [&>th]:font-medium">
                <th className="px-3 py-1.5">{t('outreach.lists.row')}</th>
                {cols.map(c => (
                  <th key={c.name} className="px-3 py-1.5 font-mono">{c.name}</th>
                ))}
                <th className="px-3 py-1.5">{t('outreach.lists.check')}</th>
              </tr>
            </thead>
            <tbody>
              {p.rows.map(r => (
                <tr key={r.row} className="border-t border-border-default/60 align-top">
                  <td className="px-3 py-1.5 tabular-nums">{r.row}</td>
                  {cols.map(c => (
                    <td key={c.name} className="px-3 py-1.5">{c.type === 'phone' ? maskPhone(r.values[c.name]) : r.values[c.name] || '-'}</td>
                  ))}
                  <td className={`px-3 py-1.5 ${r.errors.length ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>{r.errors[0] ?? t('outreach.lists.ok')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {p.invalid > p.rows.filter(r => r.errors.length).length && !!p.errors.length && (
        <details className="text-xs">
          <summary className="cursor-pointer text-foreground-muted max-md:relative max-md:hit-44">{t('outreach.lists.allErrors', { count: `${p.errors.length}${p.invalid > p.errors.length ? '+' : ''}` })}</summary>
          <ul className="mt-1 space-y-0.5 max-h-48 overflow-auto break-words">
            {p.errors.map((e, i) => (
              <li key={i} className="text-red-600 dark:text-red-400">{t('outreach.lists.rowError', { row: String(e.row), reason: e.reason })}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

export default function OutreachListsClient() {
  const t = useTranslations('controller.console')
  const text = useOutreachText()
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const [lists, setLists] = useState<ListRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [result, setResult] = useState<Outcome | null>(null)

  // New list: agent first, then where the rows come from.
  const [agentId, setAgentId] = useState('default')
  const [spec, setSpec] = useState<Spec | null>(null)
  const [source, setSource] = useState<Source>('file')
  const [name, setName] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [headers, setHeaders] = useState<string[]>([])
  const [preview, setPreview] = useState<Preview | null>(null)
  const [conn, setConn] = useState<SheetConnection | null>(null)
  const [sheetMode, setSheetMode] = useState<SheetMode>('mine')
  const [sheet, setSheet] = useState({ sheetUrl: '', sheetTitle: '' })
  const [check, setCheck] = useState<SheetCheck | null>(null)

  const load = useCallback(async () => {
    const { ok, data } = await api<{ lists: ListRow[] }>(`${API}/lists`)
    if (!ok) return setError(data.error || t('outreach.lists.loadFailed'))
    setError(null)
    setLists(data.lists)
  }, [t])
  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    setSpec(null)
    setFile(null)
    setPreview(null)
    setCheck(null)
    setMapping({})
    setHeaders([])
    if (fileRef.current) fileRef.current.value = ''
    api<{ spec: Spec }>(`${API}/lists/spec?agent=${agentId}`).then(({ ok, data }) => ok && setSpec(data.spec))
  }, [agentId])
  useEffect(() => {
    if (source !== 'sheet' || conn) return
    api<SheetConnection>(`${API}/lists/sheet`).then(({ ok, data }) => {
      if (!ok) return
      setConn(data)
      setSheetMode(data.canCreate ? 'create' : 'mine')
    })
  }, [source, conn])

  const [skills, setSkills] = useState<SkillSummary[]>([])
  const [versions, setVersions] = useState<Record<string, SkillVersionRow[]>>({})
  useEffect(() => {
    api<{ skills: SkillSummary[] }>(`${API}/skills?program=showcase-offer`).then(({ ok, data }) => ok && setSkills(data.skills.filter(s => !s.archived_at)))
  }, [])
  const loadVersions = useCallback(async (skillId: string) => {
    const { ok, data } = await api<{ versions: SkillVersionRow[] }>(`${API}/skills/${skillId}`)
    if (ok) setVersions(v => ({ ...v, [skillId]: data.versions }))
  }, [])
  useEffect(() => {
    for (const l of lists ?? []) if (l.skill_id && !versions[l.skill_id]) loadVersions(l.skill_id)
  }, [lists, versions, loadVersions])

  async function setSkill(l: ListRow, skillId: string | null, versionId: string | null) {
    setBusy(`skill-${l.id}`)
    const { ok, data } = await api<{ list: OutreachList }>(`${API}/lists/${l.id}`, { method: 'PATCH', json: { skill_id: skillId, skill_version_id: versionId } })
    setBusy(null)
    if (!ok) return toast.error(data.error || t('outreach.lists.agentFailed'))
    const title = skillId ? skills.find(s => s.id === skillId)?.title ?? l.skill_title ?? null : null
    setLists(cur => cur && cur.map(x => (x.id === l.id ? { ...x, ...data.list, skill_title: title } : x)))
    if (skillId && !versions[skillId]) loadVersions(skillId)
    toast.success(skillId ? (versionId ? t('outreach.lists.agentPinned') : t('outreach.lists.agentSet')) : t('outreach.lists.agentReverted'))
  }

  const agentOptions = [{ value: 'default', label: t('outreach.lists.showcaseBuiltin') }, ...skills.map(s => ({ value: s.id, label: Object.keys(s.inputs ?? {}).length ? s.title : t('outreach.lists.showcaseSuffix', { title: s.title }) }))]
  const agentField = agentId === 'default' ? '' : agentId
  const missing = spec ? spec.fields.filter(f => f.required && !mapping[f.name]).map(f => f.name) : []

  async function runPreview(f: File, m: Record<string, string> | null) {
    const fd = new FormData()
    fd.set('file', f)
    fd.set('agent_id', agentField)
    if (m) fd.set('mapping', JSON.stringify(m))
    setBusy('preview')
    const { ok, data } = await api<{ preview: Preview }>(`${API}/lists/preview`, { method: 'POST', body: fd })
    setBusy(null)
    if (!ok) {
      setPreview(null)
      return toast.error(data.error || t('outreach.file.unreadable'))
    }
    setPreview(data.preview)
    setHeaders(data.preview.headers)
    if (!m) setMapping(data.preview.mapping)
  }
  async function pickFile(f: File | undefined) {
    setFile(f ?? null)
    setPreview(null)
    setMapping({})
    setHeaders([])
    if (f) {
      if (!name.trim()) setName(f.name.replace(/\.[^.]+$/, ''))
      await runPreview(f, null)
    }
  }
  function editMapping(m: Record<string, string>) {
    setMapping(m)
    if (file) runPreview(file, Object.fromEntries(Object.entries(m).filter(([, v]) => v)))
  }
  const cleanMapping = () => Object.fromEntries(Object.entries(mapping).filter(([, v]) => v))

  async function upload() {
    if (!file) return toast.error(t('outreach.lists.pickFile'))
    const listName = name.trim() || file.name
    const fd = new FormData()
    fd.set('file', file)
    fd.set('name', listName)
    fd.set('agent_id', agentField)
    fd.set('mapping', JSON.stringify(cleanMapping()))
    setBusy('upload')
    const { ok, data } = await api<{ list: OutreachList; summary: ImportSummary }>(`${API}/lists`, { method: 'POST', body: fd })
    setBusy(null)
    if (!ok) return toast.error(data.error || t('outreach.lists.uploadFailed'))
    setResult(fromImport(listName, data.summary))
    setName('')
    setFile(null)
    setPreview(null)
    setMapping({})
    if (fileRef.current) fileRef.current.value = ''
    toast.success(spec?.mode === 'jobs' ? t('outreach.lists.queuedJobs', { count: String(data.summary.inserted) }) : t('outreach.lists.importedContacts', { count: String(data.summary.inserted + data.summary.updated) }))
    load()
  }

  async function checkAccess() {
    setBusy('check')
    setCheck(null)
    setPreview(null)
    const { ok, data } = await api<{ check: SheetCheck }>(`${API}/lists/sheet`, { method: 'POST', json: { agentId: agentField || null, sheetUrl: sheet.sheetUrl.trim(), ...(sheet.sheetTitle.trim() ? { sheetTitle: sheet.sheetTitle.trim() } : {}) } })
    if (!ok) {
      setBusy(null)
      return toast.error(data.error || t('outreach.lists.sheetReadFailed'))
    }
    setCheck(data.check)
    setHeaders(data.check.headers.filter(h => !h.toLowerCase().startsWith('jeffi_')))
    setMapping(data.check.mapping)
    await runSheetPreview(data.check.mapping)
    setBusy(null)
  }
  async function runSheetPreview(m: Record<string, string>) {
    const { ok, data } = await api<{ preview: Preview }>(`${API}/lists/preview`, { method: 'POST', json: { agentId: agentField || null, sheetUrl: sheet.sheetUrl.trim(), ...(sheet.sheetTitle.trim() ? { sheetTitle: sheet.sheetTitle.trim() } : {}), mapping: Object.fromEntries(Object.entries(m).filter(([, v]) => v)) } })
    if (ok) setPreview(data.preview)
  }
  function editSheetMapping(m: Record<string, string>) {
    setMapping(m)
    runSheetPreview(m)
  }

  async function connect() {
    const listName = name.trim()
    if (!listName) return toast.error(t('outreach.lists.nameList'))
    setBusy('sheet')
    const json = { name: listName, agentId: agentField || null, mapping: cleanMapping(), ...(sheetMode === 'create' ? { createTemplate: true } : { sheetUrl: sheet.sheetUrl.trim(), ...(sheet.sheetTitle.trim() ? { sheetTitle: sheet.sheetTitle.trim() } : {}) }) }
    const { ok, data } = await api<{ list: OutreachList; sync: SyncSummary; sheetUrl: string }>(`${API}/lists`, { method: 'POST', json })
    setBusy(null)
    if (!ok) return toast.error(data.error || t('outreach.lists.connectFailed'))
    setResult(fromSync(listName, data.sync))
    setName('')
    setSheet({ sheetUrl: '', sheetTitle: '' })
    setCheck(null)
    setPreview(null)
    if (sheetMode === 'create') {
      window.open(data.sheetUrl, '_blank', 'noopener')
      toast.success(t('outreach.lists.templateCreated'))
    } else toast.success(t('outreach.lists.sheetConnected'))
    load()
  }

  async function sync(l: OutreachList) {
    setBusy(l.id)
    const { ok, data } = await api<{ list: OutreachList; summary: ImportSummary; sync?: SyncSummary }>(`${API}/lists/${l.id}/sync`, { method: 'POST' })
    setBusy(null)
    if (!ok) return toast.error(data.error || t('outreach.lists.syncFailed'))
    setResult(data.sync ? fromSync(l.name, data.sync) : fromImport(l.name, data.summary))
    toast.success(t('outreach.lists.synced'))
    load()
  }

  const templateHref = (fmt: 'csv' | 'xlsx') => `${API}/lists/template?agent=${agentId}&format=${fmt}`
  const showMapping = !!headers.length && !!spec

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Card title={t('outreach.lists.newList')} hint={t('outreach.lists.newListHint')}>
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs text-foreground-muted space-y-1 block">
              <span className="block">{t('outreach.lists.agent')}</span>
              <AdminSelect ariaLabel={t('outreach.lists.agentForNew')} className="w-full" value={agentId} disabled={!canWrite} onChange={setAgentId} options={agentOptions} />
            </label>
            <label className="text-xs text-foreground-muted space-y-1 block">
              <span className="block">{t('outreach.lists.listName')}</span>
              <input aria-label={t('outreach.lists.listName')} className={fieldInputCls} placeholder={t('outreach.lists.listName')} value={name} disabled={!canWrite} onChange={e => setName(e.target.value)} />
            </label>
          </div>
          {spec && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <Badge tone={spec.mode === 'jobs' ? 'blue' : 'muted'}>{spec.mode === 'jobs' ? t('outreach.lists.becomeJobs') : t('outreach.lists.becomeContacts')}</Badge>
                {spec.fields.map(f => (
                  <span key={f.name} className="font-mono text-foreground-muted">{f.name}{f.required ? '*' : ''}</span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a className={btnGhost} href={templateHref('csv')} download>
                  {t('outreach.file.downloadCsv')}
                </a>
                <a className={btnGhost} href={templateHref('xlsx')} download>
                  {t('outreach.lists.downloadXlsx')}
                </a>
                <span className="text-xs text-foreground-muted">{t('outreach.lists.xlsxNote')}</span>
              </div>
            </div>
          )}
          <div role="group" aria-label={t('outreach.lists.sources')}>
            <Tabs tabs={[{ id: 'file', label: t('outreach.lists.uploadTab') }, { id: 'sheet', label: t('outreach.lists.sheetTab') }, { id: 'places', label: t('outreach.places.tab') }]} value={source} onChange={v => setSource(v as Source)} />
          </div>

          {source === 'file' && (
            <div className="space-y-3">
              <div className="flex min-w-0">
                <FileButton ref={fileRef} aria-label={t('outreach.lists.file')} accept=".csv,.xlsx,.xls" disabled={!canWrite} showName onFile={pickFile} />
              </div>
              {busy === 'preview' && <p className="text-xs text-foreground-muted">{t('outreach.lists.checkingRows')}</p>}
              {showMapping && <MappingEditor fields={spec!.fields} headers={headers} mapping={mapping} disabled={!canWrite} onChange={editMapping} />}
              {preview && spec && <PreviewPanel p={preview} fields={spec.fields} />}
              <div className="flex justify-end">
                <button type="button" className={btnPrimary} disabled={!canWrite || busy === 'upload' || !file || !preview || !preview.valid || !!missing.length} onClick={upload}>
                  {busy === 'upload' ? t('outreach.file.importing') : preview ? t('outreach.lists.importRows', { count: String(preview.valid) }) : t('outreach.lists.import')}
                </button>
              </div>
              {!!missing.length && <p className="text-xs text-foreground-muted">{t('outreach.lists.match', { fields: missing.join(', ') })}</p>}
            </div>
          )}

          {source === 'places' && (
            <FindBusinesses agentId={agentId} mode={spec?.mode ?? null} name={name} lists={lists} canWrite={canWrite} onAdded={(listName, summary) => { setResult(fromImport(listName, summary)); setName(''); load() }} />
          )}

          {source === 'sheet' && (
            <div className="space-y-3">
              {conn && !conn.connected && <p className="break-words text-sm text-amber-700 dark:text-amber-400">{conn.error || t('outreach.lists.notConnected')}</p>}
              {conn?.connected && (
                <div role="group" aria-label={t('outreach.lists.sheetSetup')}>
                  <Tabs tabs={[...(conn.canCreate ? [{ id: 'create', label: t('outreach.lists.createTemplate') }] : []), { id: 'mine', label: t('outreach.lists.useMine') }]} value={sheetMode} onChange={v => { setSheetMode(v as SheetMode); setCheck(null); setPreview(null) }} />
                </div>
              )}
              {conn?.connected && !conn.canCreate && (
                <p className="text-xs text-foreground-muted">{t('outreach.lists.serviceAccountNote')}</p>
              )}
              {conn?.serviceAccountEmail && sheetMode === 'mine' && (
                <p className="text-sm">
                  {t.rich('outreach.lists.shareAs', {
                    email: conn.serviceAccountEmail,
                    b: chunks => <b>{chunks}</b>,
                    code: chunks => <code dir="ltr" className="break-all text-xs">{chunks}</code>,
                  })}
                </p>
              )}
              {sheetMode === 'create' && conn?.canCreate && <p className="text-sm text-foreground-muted">{t('outreach.lists.createNote')}</p>}
              {sheetMode === 'mine' && (
                <>
                  {/* i18n-ignore: a URL shape */}
                  <input aria-label={t('outreach.lists.sheetLink')} className={fieldInputCls} placeholder="https://docs.google.com/spreadsheets/d/…" value={sheet.sheetUrl} disabled={!canWrite} onChange={e => { setSheet({ ...sheet, sheetUrl: e.target.value }); setCheck(null); setPreview(null) }} />
                  <input aria-label={t('outreach.lists.tabName')} className={fieldInputCls} placeholder={t('outreach.lists.tabNamePlaceholder')} value={sheet.sheetTitle} disabled={!canWrite} onChange={e => { setSheet({ ...sheet, sheetTitle: e.target.value }); setCheck(null); setPreview(null) }} />
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className={btnGhost} disabled={!canWrite || busy === 'check' || !sheet.sheetUrl.trim() || !conn?.connected} onClick={checkAccess}>
                      {busy === 'check' ? t('outreach.lists.checking') : t('outreach.lists.checkAccess')}
                    </button>
                    {check && <span className={`${badgeCls('green')} max-w-full truncate`} title={t('outreach.lists.canRead', { title: check.title })}>{t('outreach.lists.canRead', { title: check.title })}</span>}
                    <span className="text-xs text-foreground-muted">{t('outreach.lists.jeffiColumns')}</span>
                  </div>
                  {check && !!headers.length && spec && <MappingEditor fields={spec.fields} headers={headers} mapping={mapping} disabled={!canWrite} onChange={editSheetMapping} />}
                  {preview && spec && <PreviewPanel p={preview} fields={spec.fields} />}
                </>
              )}
              <div className="flex justify-end">
                <button type="button" className={btnPrimary} disabled={!canWrite || busy === 'sheet' || !name.trim() || !conn?.connected || (sheetMode === 'mine' && (!check || !!missing.length))} onClick={connect}>
                  {busy === 'sheet' ? t('outreach.lists.connecting') : sheetMode === 'create' ? t('outreach.lists.createAndConnect') : t('outreach.lists.connectAndSync')}
                </button>
              </div>
              {!name.trim() && <p className="text-xs text-foreground-muted">{t('outreach.lists.nameFirst')}</p>}
            </div>
          )}
        </div>
      </Card>

      {result && <Summary r={result} />}

      <Card title={t('outreach.lists.title')} flush>
        {error && <p className="break-words px-4 pb-4 sm:px-5 text-sm text-red-600 dark:text-red-400">{error}</p>}
        {!lists && !error && <div className="mx-4 mb-4 sm:mx-5 sm:mb-5 h-24 rounded-lg bg-surface-secondary animate-pulse" />}
        {lists && !lists.length && <p className="px-4 pb-4 sm:px-5 sm:pb-5 text-sm text-foreground-muted">{t('outreach.lists.empty')}</p>}
        {lists && !!lists.length && (
          <ul className="divide-y divide-border-default/60">
            {lists.map(l => {
              const ls = l.last_sync as Partial<SyncSummary> | null | undefined
              return (
                <li key={l.id} className="px-4 sm:px-5 py-3 flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 basis-64">
                    <div className="font-medium text-foreground truncate" title={l.name}>{l.name}</div>
                    <div className="text-xs text-foreground-muted">
                      {t('outreach.lists.rowCount', { count: l.row_count.toLocaleString('en-IN') })} · {l.source === 'google_sheet' ? t('outreach.lists.sheetSynced', { date: text.when(l.last_synced_at) }) : l.source === 'google_places' ? t('outreach.places.listAdded', { date: text.when(l.last_synced_at ?? l.created_at) }) : t('outreach.lists.uploaded', { date: text.when(l.created_at) })}
                      {ls && typeof ls.new === 'number' && ` · ${t('outreach.lists.lastRunStats', { new: String(ls.new), updated: String(ls.updated ?? 0), skipped: String(ls.skipped ?? 0), errors: String(ls.errors ?? 0) })}${ls.at ? ` (${text.when(ls.at)})` : ''}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {l.mode && <Badge tone={l.mode === 'jobs' ? 'blue' : 'muted'}>{l.mode === 'jobs' ? t('outreach.lists.jobs') : t('outreach.lists.contacts')}</Badge>}
                    <Badge tone={l.source === 'google_sheet' ? 'blue' : l.source === 'google_places' ? 'green' : 'muted'}>{l.source === 'google_sheet' ? t('outreach.lists.sheetTab') : l.source === 'google_places' ? t('outreach.places.tab') : t('outreach.lists.file')}</Badge>
                    {l.source === 'google_sheet' && (
                      <IconButton icon={RefreshCw} label={t('outreach.lists.syncNow')} disabled={!canWrite} busy={busy === l.id} onClick={() => sync(l)} />
                    )}
                  </div>
                  <div className="basis-full flex flex-wrap items-center gap-2">
                    {l.mode === 'jobs' ? (
                      <span className="min-w-0 break-words text-xs text-foreground-muted">{t('outreach.lists.agentName', { name: l.skill_title || t('outreach.lists.removedAgent') })}</span>
                    ) : (
                      <>
                        <AdminSelect
                          ariaLabel={t('outreach.lists.agentFor', { name: l.name })}
                          className="w-full sm:w-64"
                          value={l.skill_id ?? ''}
                          disabled={!canWrite || busy === `skill-${l.id}`}
                          onChange={v => setSkill(l, v || null, null)}
                          options={[
                            { value: '', label: t('outreach.lists.showcaseDefault') },
                            ...(l.skill_id && !skills.some(s => s.id === l.skill_id) ? [{ value: l.skill_id, label: l.skill_title || t('outreach.lists.archivedAgent') }] : []),
                            ...skills.map(s => ({ value: s.id, label: s.title })),
                          ]}
                        />
                        {l.skill_id && (
                          <AdminSelect
                            ariaLabel={t('outreach.lists.pinFor', { name: l.name })}
                            className="w-full sm:w-48"
                            value={l.skill_version_id ?? ''}
                            disabled={!canWrite || busy === `skill-${l.id}`}
                            onChange={v => setSkill(l, l.skill_id, v || null)}
                            options={[{ value: '', label: t('outreach.lists.followCurrent') }, ...(versions[l.skill_id] ?? []).map(v => ({ value: v.id, label: t('outreach.lists.pin', { version: versionRef(v) }) }))]}
                          />
                        )}
                        {l.skill_title && <span className="min-w-0 break-words text-xs text-foreground-muted">{l.skill_title}</span>}
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
