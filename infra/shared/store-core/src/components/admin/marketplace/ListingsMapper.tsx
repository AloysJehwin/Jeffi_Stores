'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { FileSpreadsheet, FileUp, Images, Save, Search, Send, Upload } from 'lucide-react'
import AdminImage from '@/components/admin/AdminImage'
import AdminSelect from '@/components/admin/AdminSelect'
import { ExportButton } from '@/components/admin/export/ExportButton'
import IconButton from '@/components/ui/IconButton'
import SuggestInput from '@/components/ui/SuggestInput'
import { Badge, Banner, Section, api, btnGhost, btnPrimary, inputCls, when, type Col, type Tone } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { Dialog } from '@/components/admin/kit/dialog'
import { FileButton } from '@/components/admin/kit/form'
import { PickHint, TickCard } from '@/components/admin/kit/tick-card'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { ListingStatus } from '@/lib/marketplace/catalog-load'
import type { ListingsPayload, ListingUnitView } from '@/lib/marketplace/catalog-routes'
import type { ColumnSource, TemplateMapping, TemplateSheet } from '@/lib/marketplace/catalog-export'
import type { ListingTaskRow, SkuReportField, SkuReportMatch } from '@/lib/marketplace/listings'
import { localizedFields } from './ColumnMapper'
import { download, postForm } from './files'
import { ListingsLoading } from './skeletons'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { CHANNEL_LABEL, type MarketplaceChannel } from '@/lib/marketplace/types'
import { consoleApiBase } from '@/lib/marketplace/channels'

type Channel = MarketplaceChannel
const LABEL: Record<Channel, string> = CHANNEL_LABEL
const PAGE = 60

const STATUS_TONE: Record<ListingStatus, Tone> = { unmapped: 'muted', mapped: 'blue', submitted: 'amber', live: 'green', rejected: 'red', inactive: 'muted' }
const FILTERS: ListingStatus[] = ['unmapped', 'mapped', 'submitted', 'live', 'rejected']

const statusOf = (u: ListingUnitView): ListingStatus => u.listing?.status ?? 'unmapped'
const subtitle = (u: ListingUnitView) => [u.variantName, u.subVariantName].filter(Boolean).join(' · ')

/** Every sellable unit with its marketplace SKU / style ID: mapped by hand or from a SKU report,
 * exported into the portal's category template, photo packs, and API submission. */
export default function ListingsMapper({ channel }: { channel: Channel }) {
  const name = LABEL[channel]
  const base = `${consoleApiBase(channel)}/listings`
  const canWrite = useCanWrite(channel)
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const [data, setData] = useState<ListingsPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [limit, setLimit] = useState(PAGE)
  const [edits, setEdits] = useState<Record<string, { marketplaceSku: string; styleId: string }>>({})
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'template' | 'images' | 'submit' | null>(null)
  const [report, setReport] = useState<{ file: File; preview: ReportPreview } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const sheetRef = useRef<HTMLInputElement>(null)
  const [sheet, setSheet] = useState<File | null>(null)
  const [sheetError, setSheetError] = useState<string | null>(null)

  const load = useCallback(async (quiet = false) => {
    const r = await api<ListingsPayload>(base)
    if (r.ok) {
      setData(r.data)
      setError(null)
    } else if (!quiet) setError(r.data.error || t('marketplace.listings.loadFailed'))
  }, [base, t])
  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => void load(true).catch(() => {}))

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (data?.units ?? []).filter(u => {
      if (filter !== 'all' && statusOf(u) !== filter) return false
      if (!needle) return true
      return [u.name, u.variantName, u.subVariantName, u.ourSku, u.listing?.marketplaceSku, u.listing?.styleId].some(v => v?.toLowerCase().includes(needle))
    })
  }, [data, q, filter])

  const dirty = Object.keys(edits)
  const value = (u: ListingUnitView, k: 'marketplaceSku' | 'styleId') => edits[u.key]?.[k] ?? u.listing?.[k] ?? ''
  const edit = (u: ListingUnitView, k: 'marketplaceSku' | 'styleId', v: string) =>
    setEdits(e => {
      const next = { ...e, [u.key]: { marketplaceSku: value(u, 'marketplaceSku'), styleId: value(u, 'styleId'), [k]: v } }
      const n = next[u.key]
      if (n.marketplaceSku === (u.listing?.marketplaceSku ?? '') && n.styleId === (u.listing?.styleId ?? '')) delete next[u.key]
      return next
    })

  async function save() {
    setBusy('save')
    const r = await api(base, {
      method: 'PUT',
      json: { rows: dirty.map(key => ({ key, marketplaceSku: edits[key].marketplaceSku.trim() || null, styleId: edits[key].styleId.trim() || null })) },
    })
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.couldNotSave'))
    toast.success(t('marketplace.listings.saved', { count: String(r.data.saved) }))
    setEdits({})
    load()
  }

  async function uploadReport(file: File, columns?: Partial<Record<SkuReportField, string>>) {
    const form = new FormData()
    form.set('file', file)
    if (columns) form.set('columns', JSON.stringify(columns))
    setBusy('report')
    const r = await postForm<ReportPreview>(`${base}?action=report`, form)
    setBusy(null)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.readReportFailed'))
    setReport({ file, preview: r.data })
  }

  async function uploadSheet(file: File) {
    const form = new FormData()
    form.set('file', file)
    setBusy('sheet')
    const r = await postForm(`${base}/submit`, form)
    setBusy(null)
    // Myntra's validation problems are long: they stay in the dialog.
    if (!r.ok) return setSheetError(r.data.error || t('marketplace.listings.sheet.failed'))
    toast.success(t('marketplace.listings.sheet.sent', { channel: name, count: String(r.data.submitted ?? 0) }))
    setSheet(null)
    load()
  }

  const toggle = (key: string) =>
    setSelected(s => {
      const next = new Set(s)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const allShown = rows.length > 0 && rows.every(u => selected.has(u.key))
  const keys = [...selected]

  if (error) return <Banner ok={false}>{error}</Banner>
  if (!data) return <ListingsLoading />

  const counts = data.units.reduce<Record<string, number>>((m, u) => ((m[statusOf(u)] = (m[statusOf(u)] ?? 0) + 1), m), {})

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Section
        title={t('marketplace.listings.title', { count: String(data.units.length) })}
        action={
          <div className="flex flex-wrap items-center gap-1">
            <ExportButton exportKey={`${channel}.listings`} query={`q=${encodeURIComponent(q.trim())}`} filters={{ statuses: filter === 'all' ? Object.keys(STATUS_TONE) : [filter] }} />
            {canWrite && (
              <>
                <IconButton icon={Upload} label={t('marketplace.listings.uploadReport')} busy={busy === 'report'} onClick={() => fileRef.current?.click()} />
                <IconButton icon={FileSpreadsheet} label={t('marketplace.listings.fillTemplate')} disabled={!keys.length} onClick={() => setDialog('template')} />
                <IconButton icon={Images} label={t('marketplace.listings.buildPack')} disabled={!keys.length} onClick={() => setDialog('images')} />
                {data.submitSupported && <IconButton icon={Send} label={t('marketplace.listings.submitTo', { channel: name })} disabled={!keys.length} onClick={() => setDialog('submit')} />}
                {data.sheetUpload && <IconButton icon={FileUp} label={t('marketplace.listings.sheet.send', { channel: name })} busy={busy === 'sheet'} onClick={() => sheetRef.current?.click()} />}
                <IconButton icon={Save} label={t('marketplace.listings.saveChanges')} variant="accent" disabled={!dirty.length} busy={busy === 'save'} onClick={save} />
              </>
            )}
          </div>
        }
      >
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={e => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) uploadReport(f)
          }}
        />
        <input
          ref={sheetRef}
          type="file"
          accept=".xlsx"
          className="hidden"
          onChange={e => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            setSheetError(null)
            setSheet(f)
          }}
        />
        <p className="mb-3 text-xs text-foreground-muted">
          {t('marketplace.listings.counts', {
            live: counts.live ?? 0,
            mapped: counts.mapped ?? 0,
            submitted: counts.submitted ?? 0,
            rejected: counts.rejected ?? 0,
            unmapped: counts.unmapped ?? 0,
          })}{' '}
          {data.submitSupported ? t('marketplace.listings.howToSubmit', { channel: name }) : t('marketplace.listings.howTo', { channel: name })}
        </p>
        <div className="mb-3 flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
            <input value={q} onChange={e => (setQ(e.target.value), setLimit(PAGE))} placeholder={t('marketplace.listings.search')} className={`${inputCls} ps-9`} />
          </div>
          <div className="sm:w-48">
            {/* i18n-keys: admin.marketing.marketplace.listings.status.* */}
            <AdminSelect value={filter} options={[{ value: 'all', label: t('marketplace.listings.allUnits') }, ...FILTERS.map(value => ({ value, label: t(`marketplace.listings.status.${value}`) }))]} onChange={v => (setFilter(v), setLimit(PAGE))} />
          </div>
        </div>
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-foreground-muted">{data.units.length ? t('marketplace.listings.noMatch') : t('marketplace.listings.noProducts')}</p>
        ) : (
          <>
            <label className="mb-2 flex items-center gap-2 text-xs text-foreground-muted">
              <input
                type="checkbox"
                checked={allShown}
                onChange={() => setSelected(s => (allShown ? new Set([...s].filter(k => !rows.some(u => u.key === k))) : new Set([...s, ...rows.map(u => u.key)])))}
              />
              {t('marketplace.listings.selectAll', { count: String(rows.length) })}
              {keys.length > 0 && <span>{t('marketplace.listings.selected', { count: String(keys.length) })}</span>}
            </label>
            <PickHint />
            <ul className="divide-y divide-border-default/60 border-y border-border-default/60">
              {rows.slice(0, limit).map(u => (
                <UnitRow
                  key={u.key}
                  u={u}
                  name={name}
                  checked={selected.has(u.key)}
                  onCheck={() => toggle(u.key)}
                  picking={selected.size > 0}
                  sku={value(u, 'marketplaceSku')}
                  style={value(u, 'styleId')}
                  onEdit={(k, v) => edit(u, k, v)}
                  dirty={!!edits[u.key]}
                  canWrite={canWrite}
                />
              ))}
            </ul>
            {rows.length > limit && (
              <div className="mt-3 text-center">
                <button type="button" className={btnGhost} onClick={() => setLimit(l => l + PAGE)}>
                  {t('marketplace.listings.showMore', { count: String(rows.length - limit) })}
                </button>
              </div>
            )}
          </>
        )}
      </Section>

      {sheet && (
        <ConfirmDialog title={t('marketplace.listings.sheet.title', { channel: name })} confirm={t('marketplace.listings.sheet.confirm')} busy={busy === 'sheet'} onClose={() => setSheet(null)} onConfirm={() => uploadSheet(sheet)}>
          <p className="break-words text-sm text-foreground-secondary">{t('marketplace.listings.sheet.body', { file: sheet.name, channel: name })}</p>
          {sheetError && <p className="mt-3 max-h-48 overflow-y-auto break-words text-sm text-red-500">{sheetError}</p>}
        </ConfirmDialog>
      )}

      {data.tasks.length > 0 && (
        <Section title={t('marketplace.listings.submissions')}>
          <Table rows={data.tasks} cols={taskCols(t)} rowKey={r => r.task_id} />
        </Section>
      )}

      {report && (
        <ReportDialog
          channel={channel}
          report={report}
          busy={busy === 'report' || busy === 'apply'}
          onColumns={cols => uploadReport(report.file, cols)}
          onClose={() => setReport(null)}
          onApply={async () => {
            const form = new FormData()
            form.set('file', report.file)
            form.set('columns', JSON.stringify(report.preview.columns))
            form.set('apply', '1')
            setBusy('apply')
            const r = await postForm(`${base}?action=report`, form)
            setBusy(null)
            if (!r.ok) return toast.error(r.data.error || t('marketplace.common.couldNotSave'))
            toast.success(t('marketplace.listings.report.mapped', { count: String(r.data.saved ?? 0) }))
            setReport(null)
            load()
          }}
        />
      )}
      {dialog === 'template' && <TemplateDialog channel={channel} keys={keys} categories={data.categories} attributeKeys={data.attributeKeys} onClose={() => setDialog(null)} />}
      {dialog === 'images' && (
        <ConfirmDialog
          title={t('marketplace.listings.pack.title', { channel: name })}
          confirm={t('marketplace.listings.pack.confirm')}
          busy={busy === 'images'}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            setBusy('images')
            const r = await download(`${base}/images`, { json: { keys }, failed: t('marketplace.common.requestFailed') })
            setBusy(null)
            if (!r.ok) return toast.error(r.error || t('marketplace.listings.pack.failed'))
            const failed = Number(r.headers?.get('x-failed') ?? 0)
            const ready = String(r.headers?.get('x-images') ?? 0)
            toast.result({ ok: !failed, text: failed ? t('marketplace.listings.pack.readyPartial', { count: ready, failed }) : t('marketplace.listings.pack.ready', { count: ready }) }, { warning: !!failed })
            setDialog(null)
          }}
        >
          <p className="text-sm text-foreground-secondary">
            {t('marketplace.listings.pack.body', { count: String(keys.length), max: String(data.imageSpec.maxImages), perPack: String(data.imageSpec.maxPerPack) })}
          </p>
          <p className="mt-2 text-xs text-foreground-muted">{channel === 'myntra' ? t('marketplace.listings.pack.noteMyntra') : t('marketplace.listings.pack.note')}</p>
        </ConfirmDialog>
      )}
      {dialog === 'submit' && (
        <ConfirmDialog
          title={t('marketplace.listings.submitTo', { channel: name })}
          confirm={tc('actions.submit')}
          busy={busy === 'submit'}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            setBusy('submit')
            const r = await api(`${base}/submit`, { method: 'POST', json: { keys } })
            setBusy(null)
            if (!r.ok) return toast.error(r.data.error || t('marketplace.listings.submit.failed'))
            const sent = { count: String(r.data.submitted ?? 0), batches: String(r.data.tasks?.length ?? 0) }
            toast.success(r.data.skipped?.length ? t('marketplace.listings.submit.donePartial', { ...sent, skipped: String(r.data.skipped.length) }) : t('marketplace.listings.submit.done', sent))
            setDialog(null)
            setSelected(new Set())
            load()
          }}
        >
          <p className="text-sm text-foreground-secondary">{t('marketplace.listings.submit.body', { count: String(keys.length), channel: name })}</p>
        </ConfirmDialog>
      )}
    </div>
  )
}

function UnitRow({
  u,
  name,
  checked,
  onCheck,
  picking,
  sku,
  style,
  onEdit,
  dirty,
  canWrite,
}: {
  u: ListingUnitView
  name: string
  checked: boolean
  onCheck: () => void
  /** Something is picked: a tap on a row picks it too. */
  picking: boolean
  sku: string
  style: string
  onEdit: (k: 'marketplaceSku' | 'styleId', v: string) => void
  dirty: boolean
  canWrite: boolean
}) {
  const t = useTranslations('admin.marketing')
  const status = statusOf(u)
  const drift = u.listing?.listedPrice != null && u.price != null && Math.abs(u.listing.listedPrice - u.price) >= 0.01
  return (
    <li className={`py-3 ${dirty ? 'bg-accent-500/5' : ''}`}>
      <TickCard on={checked} picking={picking} onToggle={onCheck} inRow>
        <div className="grid gap-x-3 gap-y-2 sm:grid-cols-[auto_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_7rem] sm:items-center">
          <input type="checkbox" className="max-sm:sr-only" checked={checked} onChange={onCheck} aria-label={t('marketplace.listings.row.select', { name: u.name })} />
          <div className="flex min-w-0 items-center gap-3">
            <AdminImage src={u.image} alt="" wrapperClassName="relative h-10 w-10 shrink-0 overflow-hidden rounded-md" className="h-full w-full object-cover" />
            <div className="min-w-0">
              <p className="truncate max-md:whitespace-normal text-sm font-medium text-foreground">{u.name}</p>
              <p className="truncate max-md:whitespace-normal max-md:[overflow-wrap:anywhere] text-xs text-foreground-muted">
                {[subtitle(u), u.ourSku].filter(Boolean).join(' · ') || '-'}
                {' · '}
                {u.imageCount ? t('marketplace.listings.row.photos', { count: u.imageCount }) : t('marketplace.listings.row.noPhotos')}
              </p>
            </div>
          </div>
          <input
            value={sku}
            onChange={e => onEdit('marketplaceSku', e.target.value)}
            disabled={!canWrite}
            placeholder={t('marketplace.listings.row.sku', { channel: name })}
            aria-label={t('marketplace.listings.row.skuFor', { channel: name, product: u.name })}
            className={inputCls}
          />
          <input
            value={style}
            onChange={e => onEdit('styleId', e.target.value)}
            disabled={!canWrite}
            placeholder={t('marketplace.listings.row.styleId')}
            aria-label={t('marketplace.listings.row.styleIdFor', { product: u.name })}
            className={inputCls}
          />
          <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
            <span title={u.listing?.issues.join('\n') || undefined}>
              <Badge tone={STATUS_TONE[status]}>{t(`marketplace.listings.status.${status}`)}</Badge>
            </span>
            {drift && (
              <span title={t('marketplace.listings.row.priceDrift', { listed: String(u.listing!.listedPrice), ours: String(u.price) })}>
                <Badge tone="amber">{t('marketplace.listings.row.price')}</Badge>
              </span>
            )}
          </div>
          {status === 'rejected' && u.listing?.issues.length ? <p className="text-xs text-red-500 sm:col-span-4 sm:col-start-2">{u.listing.issues.slice(0, 3).join(' · ')}</p> : null}
        </div>
      </TickCard>
    </li>
  )
}

// i18n-keys: admin.marketing.marketplace.listings.taskStatus.*
const taskCols = (t: ReturnType<typeof useTranslations>): Col<ListingTaskRow>[] => [
  { key: 'task', label: t('marketplace.listings.tasks.batch'), render: r => <span className="font-mono text-xs">{r.task_id}</span> },
  {
    key: 'status',
    label: t('marketplace.columns.status'),
    render: r => (
      <Badge tone={r.status === 'done' ? 'green' : r.status === 'failed' ? 'red' : 'amber'}>
        {t.has(`marketplace.listings.taskStatus.${r.status}`) ? t(`marketplace.listings.taskStatus.${r.status}`) : r.status}
      </Badge>
    ),
  },
  { key: 'rows', label: t('marketplace.listings.tasks.units'), num: true, render: r => r.row_count },
  { key: 'ok', label: t('marketplace.listings.status.live'), num: true, render: r => r.success_count },
  { key: 'bad', label: t('marketplace.listings.status.rejected'), num: true, render: r => r.error_count },
  { key: 'at', label: t('marketplace.listings.status.submitted'), render: r => when(r.submitted_at) },
]

function ConfirmDialog({ title, confirm, busy, onClose, onConfirm, children }: { title: string; confirm: string; busy: boolean; onClose: () => void; onConfirm: () => void; children: React.ReactNode }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={busy} onClick={onConfirm}>
            {busy ? t('marketplace.common.working') : confirm}
          </button>
        </>
      }
    >
      {children}
    </Dialog>
  )
}

// ── SKU report ──────────────────────────────────────────────────────────────

interface ReportPreview {
  headers: string[]
  columns: Partial<Record<SkuReportField, string>>
  matches: SkuReportMatch[]
  unmatched: string[]
  rows: number
}

const REPORT_FIELDS: SkuReportField[] = ['seller_sku', 'marketplace_sku', 'style_id', 'listed_price', 'listed_mrp']

function ReportDialog({
  channel,
  report,
  busy,
  onColumns,
  onClose,
  onApply,
}: {
  channel: Channel
  report: { file: File; preview: ReportPreview }
  busy: boolean
  onColumns: (c: Partial<Record<SkuReportField, string>>) => void
  onClose: () => void
  onApply: () => void
}) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const p = report.preview
  const by = (c: SkuReportMatch['change']) => p.matches.filter(m => m.change === c).length
  const changes = by('new') + by('update')
  const options = [{ value: '', label: t('marketplace.mapper.notInFile') }, ...p.headers.map(h => ({ value: h, label: h }))]
  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={t('marketplace.listings.report.title', { channel: LABEL[channel] })}
      description={t('marketplace.common.fileRows', { file: report.file.name, rows: String(p.rows) })}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !changes} onClick={onApply}>
            {busy ? t('marketplace.common.working') : t('marketplace.listings.report.map', { count: String(changes) })}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* i18n-keys: admin.marketing.marketplace.listings.reportFields.* */}
        {REPORT_FIELDS.map(key => (
          <AdminSelect key={key} sm label={t(`marketplace.listings.reportFields.${key}`)} value={p.columns[key] ?? ''} options={options} disabled={busy} onChange={v => onColumns({ ...p.columns, [key]: v || undefined })} />
        ))}
      </div>
      <p className="mt-4 text-sm text-foreground">
        {t('marketplace.listings.report.summary', { added: by('new'), updated: by('update'), same: by('same'), unmatched: p.unmatched.length })}
      </p>
      {p.matches.filter(m => m.change !== 'same').length > 0 && (
        <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs text-foreground-secondary">
          {p.matches
            .filter(m => m.change !== 'same')
            .slice(0, 50)
            .map(m => (
              <li key={m.key} className="truncate">
                {/* i18n-keys: admin.marketing.marketplace.listings.change.* */}
                <Badge tone={m.change === 'new' ? 'green' : 'amber'}>{t(`marketplace.listings.change.${m.change}`)}</Badge> {m.label} → {m.marketplaceSku}
                {m.styleId ? ` ${t('marketplace.listings.report.style', { id: m.styleId })}` : ''}
              </li>
            ))}
        </ul>
      )}
      {p.unmatched.length > 0 && (
        <p className="mt-3 break-words text-xs text-foreground-muted">
          {t('marketplace.listings.report.notMatched', { list: `${p.unmatched.slice(0, 15).join(', ')}${p.unmatched.length > 15 ? '…' : ''}` })}
        </p>
      )}
    </Dialog>
  )
}

// ── Template export ─────────────────────────────────────────────────────────

interface InspectResult {
  sheets: (TemplateSheet & { suggested: Record<string, ColumnSource> })[]
  saved: (TemplateMapping & { updatedAt: string }) | null
  fields: { key: string; label: string }[]
}

const FIXED = '__fixed__'

function TemplateDialog({ channel, keys, categories, attributeKeys, onClose }: { channel: Channel; keys: string[]; categories: string[]; attributeKeys: string[]; onClose: () => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const base = `${consoleApiBase(channel)}/listings/export`
  const [category, setCategory] = useState(categories[0] ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [info, setInfo] = useState<InspectResult | null>(null)
  const [sheet, setSheet] = useState('')
  const [dataStartRow, setDataStartRow] = useState(2)
  const [columns, setColumns] = useState<Record<string, ColumnSource>>({})
  const [busy, setBusy] = useState(false)

  const current = info?.sheets.find(s => s.name === sheet) ?? null

  function pick(i: InspectResult, name: string) {
    const s = i.sheets.find(x => x.name === name) ?? i.sheets[0]
    setSheet(s.name)
    const saved = i.saved && i.saved.sheet === s.name ? i.saved : null
    setDataStartRow(saved?.dataStartRow ?? s.dataStartRow)
    setColumns(saved?.columns ?? s.suggested)
  }

  async function inspect() {
    if (!file) return toast.error(t('marketplace.listings.template.chooseFirst'))
    const form = new FormData()
    form.set('file', file)
    form.set('category', category)
    form.set('attributeKeys', JSON.stringify(attributeKeys))
    setBusy(true)
    const r = await postForm<InspectResult>(`${base}?action=inspect`, form)
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.listings.template.readFailed'))
    setInfo(r.data)
    pick(r.data, r.data.saved?.sheet ?? r.data.sheets[0].name)
  }

  async function fill() {
    if (!file || !current) return
    const mapping: TemplateMapping = { sheet: current.name, headerRow: current.headerRow, dataStartRow, columns }
    const form = new FormData()
    form.set('file', file)
    form.set('category', category)
    form.set('mapping', JSON.stringify(mapping))
    form.set('keys', JSON.stringify(keys))
    setBusy(true)
    const r = await download(base, { body: form, failed: t('marketplace.common.requestFailed') })
    setBusy(false)
    if (!r.ok) return toast.error(r.error || t('marketplace.listings.template.fillFailed'))
    let blanks: Record<string, number> = {}
    try {
      blanks = JSON.parse(decodeURIComponent(r.headers?.get('x-blank-columns') ?? '%7B%7D'))
    } catch {}
    let held: { sku: string; errors: string[] }[] = []
    try {
      held = JSON.parse(decodeURIComponent(r.headers?.get('x-held-back') ?? '%5B%5D'))
    } catch {}
    const empty = Object.keys(blanks)
    const filled = t('marketplace.listings.template.filled', { count: String(r.headers?.get('x-rows') ?? keys.length) })
    const columnsLeft = `${empty.slice(0, 4).join(', ')}${empty.length > 4 ? '…' : ''}`
    const notes = [
      empty.length ? t('marketplace.listings.template.blanks', { columns: columnsLeft }) : '',
      held.length ? t('marketplace.listings.template.heldBack', { count: String(held.length), first: `${held[0].sku}: ${held[0].errors[0] ?? ''}` }) : '',
    ].filter(Boolean)
    toast.result({ ok: !notes.length, text: [filled, ...notes].join(' ') }, { warning: !!notes.length })
  }

  const sourceOptions = useMemo(() => {
    // TEMPLATE_FIELDS arrive in English; the numbered image columns share one message.
    const fields = (info?.fields ?? []).map(f => {
      const image = /^image_(\d+)$/.exec(f.key)
      return image ? { ...f, label: t('marketplace.listings.template.imageUrl', { n: image[1] }) } : f
    })
    return [
      { value: '', label: t('marketplace.listings.template.leaveBlank') },
      ...localizedFields(t, 'template', fields).map(f => ({ value: f.key, label: f.label, group: t('marketplace.listings.template.catalogue') })),
      ...attributeKeys.map(k => ({ value: `attr:${k}`, label: k, group: t('marketplace.listings.template.attributes') })),
      { value: FIXED, label: t('marketplace.listings.template.fixed'), group: t('marketplace.listings.template.other') },
    ]
  }, [info, attributeKeys, t])
  const setSource = (h: string, v: string) =>
    setColumns(c => {
      const next = { ...c }
      if (!v) delete next[h]
      else next[h] = v === FIXED ? { value: c[h]?.value ?? '' } : { field: v }
      return next
    })

  return (
    <Dialog
      open
      size="xl"
      dismissible={false}
      onClose={onClose}
      title={t('marketplace.listings.template.title', { channel: LABEL[channel] })}
      description={t('marketplace.listings.template.description', { count: String(keys.length) })}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.close')}
          </button>
          {info ? (
            <button type="button" className={btnPrimary} disabled={busy || !Object.keys(columns).length} onClick={fill}>
              {busy ? t('marketplace.common.working') : t('marketplace.listings.template.download')}
            </button>
          ) : (
            <button type="button" className={btnPrimary} disabled={busy || !file} onClick={inspect}>
              {busy ? t('marketplace.listings.template.reading') : t('marketplace.listings.template.read')}
            </button>
          )}
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="block min-w-0">
          <label htmlFor={`${channel}-template-category`} className="mb-1 block text-xs font-medium text-foreground-secondary">{t('marketplace.listings.template.category', { channel: LABEL[channel] })}</label>
          <SuggestInput id={`${channel}-template-category`} aria-describedby={`${channel}-template-hint`} suggestions={categories} value={category} onChange={setCategory} placeholder={t('marketplace.listings.template.categoryExample')} inputClassName={inputCls} />
          <span id={`${channel}-template-hint`} className="mt-1 block text-[11px] text-foreground-muted">{t('marketplace.listings.template.categoryHint')}</span>
        </div>
        <div className="block min-w-0">
          <span className="mb-1 block text-xs font-medium text-foreground-secondary">{t('marketplace.listings.template.blankFile')}</span>
          <FileButton
            aria-label={t('marketplace.listings.template.blankFile')}
            accept=".xlsx"
            showName
            onFile={f => {
              setFile(f ?? null)
              setInfo(null)
            }}
          />
        </div>
      </div>
      {info && current && (
        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {info.sheets.length > 1 && <AdminSelect sm label={t('marketplace.listings.template.sheet')} value={sheet} options={info.sheets.map(s => ({ value: s.name, label: s.name }))} onChange={v => pick(info, v)} />}
            <div>
              <span className="mb-1 block text-xs font-medium text-foreground-secondary">{t('marketplace.listings.template.headerRow')}</span>
              <p className="text-sm text-foreground">{t('marketplace.listings.template.row', { row: String(current.headerRow) })}</p>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-foreground-secondary">{t('marketplace.listings.template.firstDataRow')}</span>
              <input type="number" min={current.headerRow + 1} max={1000} value={dataStartRow} onChange={e => setDataStartRow(Math.max(current.headerRow + 1, Number(e.target.value) || current.headerRow + 1))} className={inputCls} />
            </label>
          </div>
          {info.saved && info.saved.sheet === current.name && <p className="text-xs text-foreground-muted">{t('marketplace.listings.template.usingSaved', { category, date: when(info.saved.updatedAt) })}</p>}
          <ul className="divide-y divide-border-default/60">
            {current.headers.map((h, i) =>
              h ? (
                <li key={`${i}:${h}`} className="grid grid-cols-1 gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center">
                  <span className="min-w-0 break-words text-sm text-foreground">{h}</span>
                  <div className="flex min-w-0 gap-2">
                    <div className="min-w-0 flex-1">
                      <AdminSelect sm value={columns[h] ? (columns[h].value != null ? FIXED : columns[h].field ?? '') : ''} options={sourceOptions} onChange={v => setSource(h, v)} />
                    </div>
                    {columns[h]?.value != null && (
                      <input value={columns[h].value} onChange={e => setColumns(c => ({ ...c, [h]: { value: e.target.value } }))} placeholder={t('marketplace.listings.template.value')} className={`${inputCls} min-w-0 flex-1`} />
                    )}
                  </div>
                </li>
              ) : null
            )}
          </ul>
        </div>
      )}
    </Dialog>
  )
}
