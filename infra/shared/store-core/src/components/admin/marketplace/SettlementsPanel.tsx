'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { CloudDownload, RefreshCw, Upload, X } from 'lucide-react'
import { formatDate } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import IconButton from '@/components/ui/IconButton'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { Badge, Banner, Kpi, RangePresets, Section, TabActionsPortal, api, btnGhost, btnPrimary, count, lastDays, money, when, type Col } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { Dialog } from '@/components/admin/kit/dialog'
import { useActionToast } from '@/components/admin/kit/toast'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { NormalizedLine, PayoutTotals, SettlementField, SettlementListRow, SettlementMapping, ChannelSettlementsView, UnsettledOrder } from '@/lib/marketplace/settlements'
import ColumnMapper, { localizedFields } from './ColumnMapper'
import { postForm } from './files'
import { Sk } from '@/components/admin/kit/skeleton'
import { SettlementsLoading } from './skeletons'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { CHANNEL_LABEL, type MarketplaceChannel } from '@/lib/marketplace/types'
import { consoleApiBase } from '@/lib/marketplace/channels'

type Channel = MarketplaceChannel
const LABEL: Record<Channel, string> = CHANNEL_LABEL
const OVERDUE_DAYS = 20

const fmtDate = (v: string | null, locale: string) => (v ? formatDate(v.slice(0, 10), locale, { day: 'numeric', month: 'short', year: 'numeric' }, 'UTC') : '-')
const cols = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : [])

type Field = { key: SettlementField; label: string; multiple?: boolean; hint?: string }
type Translate = ReturnType<typeof useTranslations>

const settlementCols = (t: Translate, locale: string): Col<SettlementListRow>[] => [
  { key: 'date', label: t('marketplace.settlements.cols.settled'), render: r => fmtDate(r.settled_on, locale), sort: r => r.settled_on ?? '' },
  {
    key: 'ref',
    label: t('marketplace.settlements.cols.reference'),
    render: r => (
      <span className="font-mono text-xs" title={r.file_name ?? undefined}>
        {r.settlement_ref}
      </span>
    ),
  },
  { key: 'gross', label: t('marketplace.settlements.cols.sales'), num: true, render: r => money(Number(r.gross)), sort: r => Number(r.gross) },
  { key: 'charges', label: t('marketplace.settlements.cols.charges'), num: true, render: r => money(Number(r.commission) + Number(r.fees)), sort: r => Number(r.commission) + Number(r.fees) },
  { key: 'tax', label: t('marketplace.settlements.cols.tax'), num: true, render: r => money(Number(r.tax_withheld)), sort: r => Number(r.tax_withheld) },
  { key: 'refunds', label: t('marketplace.settlements.cols.refunds'), num: true, render: r => money(Number(r.refunds)), sort: r => Number(r.refunds) },
  { key: 'net', label: t('marketplace.settlements.cols.settled'), num: true, render: r => <span className="font-medium">{money(Number(r.net_amount))}</span>, sort: r => Number(r.net_amount) },
  {
    key: 'lines',
    label: t('marketplace.settlements.cols.matched'),
    num: true,
    render: r => (
      <span title={t('marketplace.settlements.matchedTitle', { matched: String(r.matched), lines: String(r.lines) })}>
        {Number(r.lines) ? `${Math.round((Number(r.matched) / Number(r.lines)) * 100)}%` : '-'}
      </span>
    ),
    sort: r => (Number(r.lines) ? Number(r.matched) / Number(r.lines) : -1),
  },
]

const daysSince = (iso: string | null) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400_000) : null)

const unsettledCols = (t: Translate): Col<UnsettledOrder>[] => [
  { key: 'order', label: t('marketplace.columns.order'), render: r => <span className="font-mono text-xs">{r.order_number ?? r.external_order_id}</span> },
  { key: 'ext', label: t('marketplace.settlements.cols.marketplaceOrder'), render: r => <span className="font-mono text-xs text-foreground-muted">{r.external_order_id}</span> },
  { key: 'total', label: t('marketplace.settlements.cols.value'), num: true, render: r => money(Number(r.total)), sort: r => Number(r.total) },
  {
    key: 'delivered',
    label: t('marketplace.settlements.cols.delivered'),
    render: r => {
      const d = daysSince(r.delivered_at)
      return (
        <span>
          {r.delivered_at ? when(r.delivered_at) : '-'}
          {d != null && d >= OVERDUE_DAYS && (
            <span className="ms-1.5">
              <Badge tone="red">{t('marketplace.settlements.days', { count: d })}</Badge>
            </span>
          )}
        </span>
      )
    },
    sort: r => r.delivered_at ?? '',
  },
]

/** Payouts imported from the portal's settlement reports (or pulled from Flipkart), matched to orders, and what is still receivable. */
export default function SettlementsPanel({ channel }: { channel: Channel }) {
  const t = useTranslations('admin.marketing')
  const locale = useLocale()
  const name = LABEL[channel]
  const base = `${consoleApiBase(channel)}/settlements`
  const canWrite = useCanWrite(channel)
  const [range, setRange] = useState(() => lastDays(90))
  const [data, setData] = useState<(ChannelSettlementsView & { fields: Field[] }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [pulling, setPulling] = useState(false)
  const toast = useActionToast()

  // Only the latest load lands (the period switched mid-flight).
  const seq = useRef(0)
  const load = useCallback(async (quiet = false) => {
    const n = ++seq.current
    if (!quiet) setLoading(true)
    const r = await api<ChannelSettlementsView & { fields: Field[] }>(`${base}?from=${range.from}&to=${range.to}`)
    if (n !== seq.current) return
    setLoading(false)
    if (!r.ok) return quiet ? undefined : setError(r.data.error || t('marketplace.settlements.loadFailed'))
    setError(null)
    setData(r.data)
  }, [base, range, t])
  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => void load(true).catch(() => {}))

  async function pull() {
    setPulling(true)
    const r = await api<{ status?: string; message?: string }>(`${base}/pull`, { method: 'POST', json: {} })
    setPulling(false)
    toast.result({ ok: r.ok, text: r.ok ? r.data.message : r.data.error })
    if (r.ok && r.data.status === 'imported') load(true)
  }

  const tools = (
    <TabActionsPortal>
      {/* Phones: the tools line, the period at its start and the icons at its end (infra/docs/MOBILE_UI.md). */}
      <div className="flex items-center justify-end gap-1.5 max-md:w-full">
        <div className="shrink-0 max-md:me-auto">
          <RangePresets value={range} onChange={setRange} presets={[30, 90, 180, 365]} />
        </div>
        <ExportButton exportKey={`${channel}.settlements`} range={range} />
        <IconButton icon={RefreshCw} label={t('marketplace.common.refresh')} busy={loading} onClick={() => load()} />
        {data && canWrite && channel === 'flipkart' && <IconButton icon={CloudDownload} label={t('marketplace.settlements.pullFlipkart')} busy={pulling} onClick={pull} />}
        {data && canWrite && <IconButton icon={Upload} label={t('marketplace.settlements.importReport')} variant="accent" onClick={() => fileRef.current?.click()} />}
      </div>
    </TabActionsPortal>
  )
  if (!data)
    return (
      <div className="space-y-5 max-md:space-y-4">
        {tools}
        {error ? <Banner ok={false}>{error}</Banner> : <SettlementsLoading />}
      </div>
    )
  const totals = data.totals
  const rec = data.receivable

  return (
    <div className="space-y-5 max-md:space-y-4">
      {tools}
      {error && <Banner ok={false}>{error}</Banner>}

      <ListBusy nav={false} busy={loading}>
      <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area={`marketplace.${channel}.settlements.kpis`} period={range}>
        <Kpi label={t('marketplace.settlements.kpi.toBank')} value={money(totals.net)} sub={t('marketplace.settlements.kpi.payouts', { count: count(totals.count) })} highlight />
        <Kpi
          label={t('marketplace.settlements.cols.charges')}
          value={money(totals.commission + totals.fees)}
          sub={totals.gross ? t('marketplace.settlements.kpi.ofSales', { percent: ((100 * (totals.commission + totals.fees)) / totals.gross).toFixed(1) }) : undefined}
        />
        <Kpi label={t('marketplace.settlements.cols.tax')} value={money(totals.tax)} sub={t('marketplace.settlements.kpi.claim')} />
        <Kpi
          label={t('marketplace.settlements.kpi.receivable')}
          value={money(rec.unsettledValue)}
          sub={
            rec.overdueOrders
              ? t('marketplace.settlements.kpi.overdue', { count: count(rec.overdueOrders), days: OVERDUE_DAYS })
              : t('marketplace.settlements.kpi.unsettled', { count: count(rec.unsettledOrders) })
          }
        />
      </WidgetArea>

      <Section title={t('marketplace.settlements.payouts')}>
        <Table rows={data.settlements} cols={settlementCols(t, locale)} rowKey={r => r.id} empty={t('marketplace.settlements.noPayouts', { channel: name })} />
        <p className="mt-3 text-xs text-foreground-muted">
          {t('marketplace.settlements.note', { channel: name })}
          {channel === 'myntra' ? ` ${t('marketplace.settlements.noteMyntra')}` : ''}
          {channel === 'flipkart' ? ` ${t('marketplace.settlements.noteFlipkart')}` : ''}
          {data.mapping ? ` ${t('marketplace.settlements.noteMapping')}` : ''}
        </p>
      </Section>

      <Section title={t('marketplace.settlements.unsettledTitle', { count: count(rec.unsettledOrders) })}>
        <Table rows={data.unsettled} cols={unsettledCols(t)} rowKey={r => r.external_order_id} empty={t('marketplace.settlements.allSettled')} />
        {rec.oldestUnsettledAt && <p className="mt-3 text-xs text-foreground-muted">{t('marketplace.settlements.oldest', { date: when(rec.oldestUnsettledAt) })}</p>}
      </Section>
      </div>
      </ListBusy>

      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) setFile(f)
        }}
      />
      {file && (
        <ImportDialog
          channel={channel}
          file={file}
          onClose={() => setFile(null)}
          onDone={() => {
            setFile(null)
            load(true)
          }}
        />
      )}
    </div>
  )
}

interface ImportPreview {
  fields: Field[]
  headers: string[]
  mapping: SettlementMapping
  problems: string[]
  rows: number
  samples: Record<string, string>
  preview: Omit<NormalizedLine, 'raw'>[]
  errors: { row: number; message: string }[]
  payouts: PayoutTotals[]
}

// i18n-keys: admin.marketing.marketplace.settlements.lineType.*
const lineTypeLabel = (t: Translate, type: string) => (t.has(`marketplace.settlements.lineType.${type}`) ? t(`marketplace.settlements.lineType.${type}`) : type)

const previewCols = (t: Translate): Col<Omit<NormalizedLine, 'raw'>>[] => [
  { key: 'row', label: t('marketplace.settlements.cols.row'), num: true, render: l => l.rowNumber },
  { key: 'type', label: t('marketplace.settlements.cols.type'), render: l => <Badge tone={l.lineType === 'sale' ? 'green' : l.lineType === 'refund' ? 'red' : 'muted'}>{lineTypeLabel(t, l.lineType)}</Badge> },
  { key: 'order', label: t('marketplace.columns.order'), render: l => <span className="font-mono text-xs">{l.externalOrderId ?? '-'}</span> },
  { key: 'gross', label: t('marketplace.settlements.cols.sale'), num: true, render: l => money(l.gross) },
  { key: 'charges', label: t('marketplace.settlements.cols.lineCharges'), num: true, render: l => money(l.commission + l.fees + l.taxWithheld) },
  { key: 'net', label: t('marketplace.settlements.cols.net'), num: true, render: l => money(l.net) },
]

function ImportDialog({ channel, file, onClose, onDone }: { channel: Channel; file: File; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const url = `${consoleApiBase(channel)}/settlements/import`
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [mapping, setMapping] = useState<SettlementMapping>({})
  const [checked, setChecked] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(
    async (m: SettlementMapping | null, commit = false) => {
      const form = new FormData()
      form.set('file', file)
      if (m) form.set('mapping', JSON.stringify(m))
      if (commit) form.set('commit', '1')
      setBusy(true)
      const r = await postForm<ImportPreview & { ok?: boolean; settlements?: number; lines?: number; matched?: number }>(url, form)
      setBusy(false)
      return r
    },
    [file, url]
  )

  const check = useCallback(
    async (m: SettlementMapping | null) => {
      const r = await run(m)
      if (!r.ok) return setError(r.data.error || t('marketplace.common.readReportFailed'))
      setError(null)
      setPreview(r.data)
      setMapping(r.data.mapping)
      setChecked(JSON.stringify(r.data.mapping))
    },
    [run, t]
  )
  useEffect(() => {
    check(null)
  }, [check])

  async function commit() {
    const r = await run(mapping, true)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.importFailed'))
    const d = r.data
    toast.result(
      { ok: true, text: t('marketplace.settlements.imported', { lines: count(d.lines ?? 0), payouts: count(d.settlements ?? 0), matched: count(d.matched ?? 0) }) },
      { warning: (d.matched ?? 0) < (d.lines ?? 0) }
    )
    onDone()
  }

  const fields = localizedFields(t, 'settlement', preview?.fields ?? [])
  const first: Record<string, string | null> = Object.fromEntries(fields.map(f => [f.key, cols(mapping[f.key])[0] ?? null]))
  const onFirst = (next: Record<string, string | null>) =>
    setMapping(prev => {
      const out: SettlementMapping = {}
      for (const f of fields) {
        const head = next[f.key]
        const rest = f.multiple ? cols(prev[f.key]).slice(1).filter(c => c !== head) : []
        const all = head ? [head, ...rest] : rest
        if (all.length) out[f.key] = f.multiple ? all : all[0]
      }
      return out
    })
  const extra = (key: SettlementField, change: (list: string[]) => string[]) =>
    setMapping(prev => {
      const list = change(cols(prev[key]))
      const out = { ...prev }
      if (list.length) out[key] = list
      else delete out[key]
      return out
    })
  const dirty = JSON.stringify(mapping) !== checked
  const p = preview
  const multi = fields.filter(f => f.multiple && cols(mapping[f.key]).length)

  return (
    <Dialog
      open
      size="xl"
      dismissible={false}
      onClose={onClose}
      title={t('marketplace.settlements.importTitle', { channel: LABEL[channel] })}
      description={p ? t('marketplace.common.fileRows', { file: file.name, rows: count(p.rows) }) : file.name}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          {dirty ? (
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => check(mapping)}>
              {busy ? t('marketplace.common.checking') : t('marketplace.common.checkMapping')}
            </button>
          ) : (
            <button type="button" className={btnPrimary} disabled={busy || !p || p.problems.length > 0 || !p.payouts.length} onClick={commit}>
              {busy ? t('marketplace.common.working') : t('marketplace.settlements.importCount', { count: count(p?.payouts.length ?? 0) })}
            </button>
          )}
        </>
      }
    >
      {error && <Banner ok={false}>{error}</Banner>}
      {!p ? (
        !error && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="space-y-1.5">
                <Sk className="h-3 w-24" />
                <Sk className="h-control rounded-lg" />
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-5 max-md:space-y-4">
          <div>
            <p className="mb-2 text-xs text-foreground-muted">{t('marketplace.settlements.matchHint')}</p>
            <ColumnMapper fields={fields} headers={p.headers} value={first} onChange={onFirst} samples={p.samples} disabled={busy} />
          </div>
          {multi.length > 0 && (
            <div className="space-y-2">
              {multi.map(f => {
                const list = cols(mapping[f.key])
                const left = p.headers.filter(h => !list.includes(h))
                return (
                  <div key={f.key} className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-foreground-secondary">{f.label}:</span>
                    {list.map((c, i) => (
                      <span key={c} className="inline-flex max-w-full items-center gap-1 rounded-md border border-border-default bg-surface px-2 py-0.5 text-xs">
                        <span className="truncate">{c}</span>
                        {i > 0 && (
                          <button type="button" aria-label={t('marketplace.settlements.removeColumn', { column: c })} title={t('marketplace.settlements.removeColumn', { column: c })} className="relative hit-44 shrink-0 text-foreground-muted hover:text-foreground" onClick={() => extra(f.key, l => l.filter(x => x !== c))}>
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </span>
                    ))}
                    {left.length > 0 && (
                      <div className="w-full sm:w-56">
                        <AdminSelect xs value="" placeholder={t('marketplace.settlements.addColumn')} options={[{ value: '', label: t('marketplace.settlements.addColumn') }, ...left.map(h => ({ value: h, label: h }))]} onChange={v => v && extra(f.key, l => [...l, v])} />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {dirty ? (
            <p className="text-sm text-foreground-muted">{t('marketplace.settlements.checkToSee')}</p>
          ) : (
            <>
              {p.problems.length > 0 && <Banner ok={false}>{p.problems.join(' ')}</Banner>}
              {p.payouts.length > 0 && (
                <div>
                  <p className="mb-2 text-sm font-medium text-foreground">
                    {t('marketplace.settlements.total', { count: count(p.payouts.length), amount: money(p.payouts.reduce((s, x) => s + x.net, 0)) })}
                  </p>
                  <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-foreground-secondary">
                    {p.payouts.slice(0, 30).map(x => (
                      <li key={x.ref} className="flex flex-wrap justify-between gap-2">
                        <span className="min-w-0 truncate font-mono">{x.ref}</span>
                        <span>
                          {t.rich('marketplace.settlements.payoutLine', {
                            lines: count(x.lines),
                            sales: money(x.gross),
                            charges: money(x.commission + x.fees),
                            net: money(x.net),
                            b: chunks => <span className="font-medium text-foreground">{chunks}</span>,
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {p.preview.length > 0 && <Table rows={p.preview} cols={previewCols(t)} rowKey={l => String(l.rowNumber)} />}
              {p.errors.length > 0 && (
                <p className="text-xs text-amber-600">
                  {t('marketplace.settlements.skipped', { count: p.errors.length, errors: p.errors.slice(0, 3).map(e => t('marketplace.settlements.rowError', { row: e.row, message: e.message })).join('; ') })}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </Dialog>
  )
}
