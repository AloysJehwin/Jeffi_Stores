'use client'

import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { Banner, Section, btnGhost, btnPrimary, count } from '@/components/admin/channels/ui'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { AjioMapping, AjioReportKind } from '@/lib/marketplace/ajio-reports'
import ColumnMapper, { type MapperField } from './ColumnMapper'
import { postForm } from './files'

const ENDPOINT = '/api/admin/ajio/reports'
const KINDS: { value: AjioReportKind; label: string; hint: string }[] = [
  { value: 'orders', label: 'Order report', hint: 'New orders and their status' },
  { value: 'shipments', label: 'Shipment report', hint: 'AWB, courier and shipment date of imported orders' },
  { value: 'returns', label: 'Returns (RTV) report', hint: 'Returns and RTOs of imported orders' },
]

interface Preview {
  fields: MapperField[]
  headers: string[]
  mapping: AjioMapping
  problems: string[]
  rows: number
  samples: Record<string, string>
  ready: number
  skipped: number
  errors: string[]
}

interface Result {
  imported: number
  unchanged: number
  pending: number
  failed: number
  skipped: number
  error: string | null
  errors: string[]
}

const summary = (r: Result) =>
  [
    `Imported ${count(r.imported)}`,
    r.unchanged ? `${count(r.unchanged)} unchanged` : null,
    r.pending ? `${count(r.pending)} still processing` : null,
    r.failed ? `${count(r.failed)} failed` : null,
    r.skipped ? `${count(r.skipped)} row(s) skipped` : null,
  ]
    .filter(Boolean)
    .join(', ') + '.'

/** Imports the reports an AJIO seller downloads from Seller Central (AJIO has no seller API). */
export default function AjioReportImport() {
  const canWrite = useCanWrite('ajio')
  const toast = useActionToast()
  const input = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState<AjioReportKind>('orders')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [mapping, setMapping] = useState<AjioMapping>({})
  const [checked, setChecked] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const send = async <T,>(f: File, m: AjioMapping | null, commit: boolean) => {
    const form = new FormData()
    form.set('file', f)
    form.set('kind', kind)
    if (m) form.set('mapping', JSON.stringify(m))
    if (commit) form.set('commit', '1')
    setBusy(true)
    const r = await postForm<T>(ENDPOINT, form)
    setBusy(false)
    return r
  }

  const reset = () => {
    setFile(null)
    setPreview(null)
    setError(null)
  }

  const check = async (f: File, m: AjioMapping | null) => {
    const r = await send<Preview>(f, m, false)
    if (!r.ok) return setError(r.data.error || 'Could not read the report')
    setError(null)
    setPreview(r.data)
    setMapping(r.data.mapping)
    setChecked(JSON.stringify(r.data.mapping))
  }

  const commit = async () => {
    if (!file) return
    const r = await send<Result>(file, mapping, true)
    if (!r.ok) return toast.error(r.data.error || 'Could not import')
    toast.result({ ok: true, text: summary(r.data) }, { warning: !!(r.data.failed || r.data.skipped || r.data.pending) })
    setResult(r.data)
    reset()
  }

  const dirty = JSON.stringify(mapping) !== checked

  return (
    <Section title="Import AJIO reports">
      <div className="space-y-3">
        <p className="text-xs text-foreground-muted">
          Download a report from AJIO Seller Central and upload it here. Import the order report first: shipment and return reports only update orders already imported. Importing an
          order that has already shipped takes its units from stock. If the order report has AJIO&apos;s B2B invoice number, map it: your GST report uses it.
        </p>
        {!canWrite ? (
          <p className="text-sm text-foreground-muted">Importing needs AJIO write access.</p>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-full sm:w-64">
              <AdminSelect
                label="Report"
                value={kind}
                options={KINDS}
                disabled={busy}
                onChange={v => {
                  setKind(v as AjioReportKind)
                  setResult(null)
                  reset()
                }}
              />
            </div>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => input.current?.click()}>
              <Upload className="h-4 w-4" /> Choose file
            </button>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.xls,.csv"
              aria-label="AJIO report file"
              className="hidden"
              onChange={e => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f) return
                reset()
                setResult(null)
                setFile(f)
                void check(f, null)
              }}
            />
          </div>
        )}
        {error && <Banner ok={false}>{error}</Banner>}
        {result && (
          <div className="space-y-1">
            <Banner ok={!result.failed}>{summary(result)}</Banner>
            {result.error && <p className="text-xs text-amber-600">{result.error}</p>}
            {result.errors.length > 0 && <p className="text-xs text-amber-600">{result.errors.slice(0, 5).join(' ')}</p>}
          </div>
        )}
        {file && preview && (
          <div className="space-y-3">
            <p className="text-sm text-foreground">
              {file.name} · {count(preview.rows)} rows
            </p>
            <ColumnMapper fields={preview.fields} headers={preview.headers} value={mapping} onChange={setMapping} samples={preview.samples} disabled={busy} />
            {!dirty && preview.problems.length > 0 && <Banner ok={false}>{preview.problems.join(' ')}</Banner>}
            {!dirty && preview.errors.length > 0 && (
              <p className="text-xs text-amber-600">
                {count(preview.skipped)} row(s) will be skipped. {preview.errors.slice(0, 5).join(' ')}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnGhost} disabled={busy} onClick={reset}>
                Cancel
              </button>
              {dirty ? (
                <button type="button" className={btnPrimary} disabled={busy} onClick={() => void check(file, mapping)}>
                  {busy ? 'Checking…' : 'Check mapping'}
                </button>
              ) : (
                <button type="button" className={btnPrimary} disabled={busy || preview.problems.length > 0 || !preview.ready} onClick={commit}>
                  {busy ? 'Working…' : `Import ${count(preview.ready)} record(s)`}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </Section>
  )
}
