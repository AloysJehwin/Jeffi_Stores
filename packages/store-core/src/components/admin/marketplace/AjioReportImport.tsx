'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Upload } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { Banner, Section, btnGhost, btnPrimary, count } from '@/components/admin/channels/ui'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { AjioMapping, AjioReportKind } from '@/lib/marketplace/ajio-reports'
import ColumnMapper, { localizedFields, type MapperField } from './ColumnMapper'
import { postForm } from './files'

const ENDPOINT = '/api/admin/ajio/reports'
const KINDS: AjioReportKind[] = ['orders', 'shipments', 'returns']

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

const summary = (t: ReturnType<typeof useTranslations>, r: Result) =>
  t('marketplace.ajioReports.summary.sentence', {
    parts: [
      t('marketplace.ajioReports.summary.imported', { count: count(r.imported) }),
      r.unchanged ? t('marketplace.ajioReports.summary.unchanged', { count: count(r.unchanged) }) : null,
      r.pending ? t('marketplace.ajioReports.summary.pending', { count: count(r.pending) }) : null,
      r.failed ? t('marketplace.ajioReports.summary.failed', { count: count(r.failed) }) : null,
      r.skipped ? t('marketplace.ajioReports.summary.skipped', { count: count(r.skipped) }) : null,
    ]
      .filter(Boolean)
      .join(', '),
  })

/** Imports the reports an AJIO seller downloads from Seller Central (AJIO has no seller API). */
export default function AjioReportImport() {
  const canWrite = useCanWrite('ajio')
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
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
    if (!r.ok) return setError(r.data.error || t('marketplace.common.readReportFailed'))
    setError(null)
    setPreview(r.data)
    setMapping(r.data.mapping)
    setChecked(JSON.stringify(r.data.mapping))
  }

  const commit = async () => {
    if (!file) return
    const r = await send<Result>(file, mapping, true)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.importFailed'))
    toast.result({ ok: true, text: summary(t, r.data) }, { warning: !!(r.data.failed || r.data.skipped || r.data.pending) })
    setResult(r.data)
    reset()
  }

  const dirty = JSON.stringify(mapping) !== checked

  return (
    <Section title={t('marketplace.ajioReports.title')}>
      <div className="space-y-3">
        <p className="text-xs text-foreground-muted">{t('marketplace.ajioReports.intro')}</p>
        {!canWrite ? (
          <p className="text-sm text-foreground-muted">{t('marketplace.ajioReports.needsAccess')}</p>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-full sm:w-64">
              <AdminSelect
                label={t('marketplace.ajioReports.report')}
                value={kind}
                // i18n-keys: admin.marketing.marketplace.ajioReports.kinds.*
                options={KINDS.map(k => ({ value: k, label: t(`marketplace.ajioReports.kinds.${k}.label`), hint: t(`marketplace.ajioReports.kinds.${k}.hint`) }))}
                disabled={busy}
                onChange={v => {
                  setKind(v as AjioReportKind)
                  setResult(null)
                  reset()
                }}
              />
            </div>
            <button type="button" className={btnGhost} disabled={busy} onClick={() => input.current?.click()}>
              <Upload className="h-4 w-4" /> {t('marketplace.common.chooseFile')}
            </button>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.xls,.csv"
              aria-label={t('marketplace.ajioReports.fileLabel')}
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
            <Banner ok={!result.failed}>{summary(t, result)}</Banner>
            {result.error && <p className="text-xs text-amber-600 [overflow-wrap:anywhere]">{result.error}</p>}
            {result.errors.length > 0 && <p className="text-xs text-amber-600">{result.errors.slice(0, 5).join(' ')}</p>}
          </div>
        )}
        {file && preview && (
          <div className="space-y-3">
            <p className="text-sm text-foreground">{t('marketplace.common.fileRows', { file: file.name, rows: count(preview.rows) })}</p>
            <ColumnMapper fields={localizedFields(t, 'ajioReports', preview.fields)} headers={preview.headers} value={mapping} onChange={setMapping} samples={preview.samples} disabled={busy} />
            {!dirty && preview.problems.length > 0 && <Banner ok={false}>{preview.problems.join(' ')}</Banner>}
            {!dirty && preview.errors.length > 0 && (
              <p className="text-xs text-amber-600">
                {t('marketplace.ajioReports.willSkip', { count: count(preview.skipped) })} {preview.errors.slice(0, 5).join(' ')}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnGhost} disabled={busy} onClick={reset}>
                {tc('actions.cancel')}
              </button>
              {dirty ? (
                <button type="button" className={btnPrimary} disabled={busy} onClick={() => void check(file, mapping)}>
                  {busy ? t('marketplace.common.checking') : t('marketplace.common.checkMapping')}
                </button>
              ) : (
                <button type="button" className={btnPrimary} disabled={busy || preview.problems.length > 0 || !preview.ready} onClick={commit}>
                  {busy ? t('marketplace.common.working') : t('marketplace.ajioReports.importRecords', { count: count(preview.ready) })}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </Section>
  )
}
