'use client'

import { useRef, useState } from 'react'
import { Download, FileSpreadsheet, UploadCloud } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useOverviewData } from '@/components/admin/overview/kit'
import { Banner, Section, btnGhost, when } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'
import DesktopOnlyNotice from '@/components/admin/DesktopOnlyNotice'
import JobDetail from './JobDetail'
import { JobBadge, type ImportJob } from './shared'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

const MAX_BYTES = 15 * 1024 * 1024
const EXTENSIONS = ['.xlsx', '.xls', '.csv']

/** Client-side check before uploading; the server repeats it. `t` is admin.core. */
export function fileProblem(file: { name: string; size: number }, t: ReturnType<typeof useTranslations>): string | null {
  const ext = file.name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? ''
  if (!EXTENSIONS.includes(ext)) return t('dataSource.import.wrongType')
  if (file.size === 0) return t('dataSource.import.emptyFile')
  if (file.size > MAX_BYTES) return t('dataSource.import.tooLarge', { size: (file.size / 1024 / 1024).toFixed(1) })
  return null
}

interface UploadResult {
  jobId: string
  totalRows: number
  products?: number
  invalid?: number
  duplicate?: boolean
  warnings?: string[]
}

export default function ImportTab({ refreshKey, onQueued }: { refreshKey: number; onQueued: () => void }) {
  const tz = useStoreConfig().region?.timeZone
  const t = useTranslations('admin.core')
  const india = useStoreIsIndia()
  const canWrite = useCanWrite('products')
  const inputRef = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState(false)
  const toast = useActionToast()
  const setProblem = (text: string | null) => text && toast.error(text)
  const [result, setResult] = useState<(UploadResult & { file: string }) | null>(null)
  const last = useOverviewData<{ jobs: ImportJob[] }>(result ? null : `/api/admin/data-source/jobs?source=upload&limit=1&k=${refreshKey}`)
  const lastJob = last.data?.jobs?.[0] ?? null

  const upload = async (file: File | undefined) => {
    if (!file || busy || !canWrite) return
    const bad = fileProblem(file, t)
    if (bad) {
      setProblem(bad)
      return
    }
    setProblem(null)
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await fetch('/api/admin/data-source/import', { method: 'POST', credentials: 'include', body: fd })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setProblem(body.error || t('dataSource.import.failed', { status: res.status }))
        return
      }
      setResult({ ...(body as UploadResult), file: file.name })
      if ((body as UploadResult).duplicate) toast.info(t('dataSource.import.duplicate'))
      onQueued()
    } catch {
      setProblem(t('dataSource.import.dropped'))
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const disabled = !canWrite || busy

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
      <div className="md:col-span-3 space-y-4">
        <div className="md:hidden">
          <DesktopOnlyNotice title={t('dataSource.import.desktopTitle')} message={t('dataSource.import.desktopMessage')} />
        </div>
        <div className="hidden md:block">
          <Section title={t('dataSource.import.uploadTitle')}>
            <div
              role="button"
              tabIndex={disabled ? -1 : 0}
              aria-disabled={disabled}
              aria-label={t('dataSource.import.dropLabel')}
              onClick={() => !disabled && inputRef.current?.click()}
              onKeyDown={e => {
                if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault()
                  inputRef.current?.click()
                }
              }}
              onDragOver={e => {
                e.preventDefault()
                if (!disabled) setDrag(true)
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={e => {
                e.preventDefault()
                setDrag(false)
                if (!disabled) upload(e.dataTransfer.files?.[0])
              }}
              data-tour="dataSource.drop"
              className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-10 text-center transition-colors ${
                disabled ? 'opacity-60 cursor-not-allowed border-border-default' : drag ? 'border-accent-500 bg-accent-500/5 cursor-copy' : 'border-border-default hover:border-accent-500/60 cursor-pointer'
              }`}
            >
              <UploadCloud className="w-8 h-8 text-foreground-muted" />
              <p className="text-sm font-medium text-foreground">
                {busy ? t('dataSource.import.uploading') : canWrite ? t('dataSource.import.drop') : t('dataSource.import.readOnly')}
              </p>
              <p className="text-xs text-foreground-muted">{t('dataSource.import.limits')}</p>
              <input id="ds-upload" ref={inputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" disabled={disabled} onChange={e => upload(e.target.files?.[0])} />
            </div>
          </Section>
        </div>

        {result ? (
          <Section title={t('dataSource.import.importOf', { file: result.file })}>
            <div className="space-y-3">
              {!result.duplicate && (result.invalid ?? 0) > 0 && (
                <Banner ok={false}>{t('dataSource.import.invalid', { invalid: result.invalid ?? 0, total: result.totalRows })}</Banner>
              )}
              {(result.warnings ?? []).length > 0 && (
                <ul className="text-xs text-amber-700 dark:text-amber-400 list-disc pl-5 space-y-0.5">
                  {result.warnings!.map(w => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              <JobDetail id={result.jobId} />
            </div>
          </Section>
        ) : (
          lastJob && (
            <Section title={t('dataSource.import.last')} action={<JobBadge status={lastJob.status} errors={lastJob.error_count} />}>
              <p className="text-xs text-foreground-muted mb-3">{t('dataSource.import.started', { date: when(lastJob.created_at, tz) })}</p>
              <JobDetail id={lastJob.id} />
            </Section>
          )
        )}
      </div>

      <div className="hidden md:col-span-2 md:block space-y-4 lg:self-start admin-sticky-pane">
        <Section title={t('dataSource.import.template')}>
          <div className="flex flex-wrap gap-2">
            <a href={india ? '/api/admin/data-source/template' : '/api/admin/data-source/template?abroad=1'} className={btnGhost}>
              <FileSpreadsheet className="w-4 h-4" /> {t('dataSource.import.excelTemplate')}
            </a>
            <a href={`/api/admin/data-source/template?format=csv${india ? '' : '&abroad=1'}`} className={btnGhost}>
              <Download className="w-4 h-4" /> {t('dataSource.import.csvTemplate')}
            </a>
          </div>
          <p className="mt-3 text-xs text-foreground-muted">{t('dataSource.import.templateHelp')}</p>
        </Section>
        <Section title={t('dataSource.import.howTitle')}>
          <ul className="text-sm text-foreground-secondary list-disc pl-5 space-y-1.5">
            <li>{t.rich('dataSource.import.howSku', { b: chunks => <b>{chunks}</b> })}</li>
            <li>{t('dataSource.import.howBlank')}</li>
            <li>{t('dataSource.import.howMatched')}</li>
            <li>{t.rich('dataSource.import.howImages', { code: chunks => <code>{chunks}</code> })}</li>
            <li>{t('dataSource.import.howSkipped')}</li>
            <li>{t('dataSource.import.howExamples')}</li>
          </ul>
        </Section>
      </div>
    </div>
  )
}
