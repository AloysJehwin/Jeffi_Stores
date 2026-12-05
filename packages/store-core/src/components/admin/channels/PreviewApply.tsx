'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { useActionToast } from '@/components/admin/kit/toast'

// Every console change: preview first (validation problems and before/after), then Apply.

interface Outcome {
  ok: boolean
  preview: boolean
  summary: string
  before?: unknown
  after?: unknown
  problems: string[]
  error?: string
}

function Value({ v }: { v: unknown }) {
  if (v == null) return <span className="text-foreground-muted">-</span>
  if (typeof v !== 'object') return <span>{String(v)}</span>
  return <pre className="text-[11px] whitespace-pre-wrap break-words max-h-64 overflow-auto bg-surface rounded p-2 border border-border-default">{JSON.stringify(v, null, 2)}</pre>
}

export default function PreviewApply({
  endpoint,
  payload,
  onClose,
  onDone,
  applyLabel,
  writeScope,
}: {
  writeScope: string
  endpoint: string
  payload: Record<string, unknown>
  onClose: () => void
  onDone?: (summary: string) => void
  applyLabel?: string
}) {
  const t = useTranslations('admin.customers')
  const [preview, setPreview] = useState<Outcome | null>(null)
  const [result, setResult] = useState<Outcome | null>(null)
  const [busy, setBusy] = useState(true)
  const canWrite = useCanWrite(writeScope)
  const toast = useActionToast()

  useEffect(() => {
    let live = true
    api<Outcome>(endpoint, { method: 'POST', json: { ...payload, preview: true } }).then(r => {
      if (!live) return
      setPreview(r.ok ? r.data : { ok: false, preview: true, summary: '', problems: [r.data.error || t('channels.preview.failed')] })
      setBusy(false)
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, payload])

  async function apply() {
    setBusy(true)
    const r = await api<Outcome>(endpoint, { method: 'POST', json: { ...payload, preview: false } })
    setBusy(false)
    const out = r.data.summary ? r.data : { ok: false, preview: false, summary: '', problems: [r.data.error || t('channels.preview.requestFailed')] }
    setResult(out)
    if (out.ok) toast.success(out.summary ? t('channels.preview.saved', { summary: out.summary }) : t('channels.preview.done'))
    else toast.error(out.problems[0] || t('channels.preview.requestFailed'))
    if (out.ok) onDone?.(out.summary)
  }

  const shown = result ?? preview
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={shown?.summary || t('channels.preview.checking')}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {result?.ok ? t('channels.preview.close') : t('channels.preview.cancel')}
          </button>
          {!result?.ok && (
            <button type="button" className={btnPrimary} disabled={busy || !preview?.ok || !canWrite} onClick={apply}>
              {busy ? t('channels.preview.working') : applyLabel ?? t('channels.preview.apply')}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {shown?.problems?.length ? (
          <ul className="rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3 text-sm list-disc pl-6 space-y-1">
            {shown.problems.map(p => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : null}
        {result?.ok && <p className="text-sm text-foreground-muted">{t('channels.preview.applied')}</p>}
        {shown && (shown.before !== undefined || shown.after !== undefined) && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-sm break-words">
            <div>
              <p className="text-xs text-foreground-muted uppercase mb-1">{t('channels.preview.before')}</p>
              <Value v={shown.before} />
            </div>
            <div>
              <p className="text-xs text-foreground-muted uppercase mb-1">{t('channels.preview.after')}</p>
              <Value v={shown.after} />
            </div>
          </div>
        )}
        {!shown && <p className="text-sm text-foreground-muted">{t('channels.preview.validating')}</p>}
      </div>
    </Dialog>
  )
}
