'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { WF_API } from '../workflows/types'

export type BulkMeta = { key: string; value: string } | null

type Action = { kind: 'rerun'; version: 'original' | 'latest' } | { kind: 'cancel' }
type Result = { count: number; capped: boolean; done?: number; failed?: { runId: string; reason: string }[] }

// `label` and `sentence` are keys under runs.bulk.
// i18n-keys: controller.workflows.runs.bulk.*
const ACTIONS: { id: string; label: string; action: Action; sentence: string }[] = [
  { id: 'rerun-original', label: 'rerunFailed', action: { kind: 'rerun', version: 'original' }, sentence: 'willRerun' },
  { id: 'rerun-latest', label: 'rerunLatest', action: { kind: 'rerun', version: 'latest' }, sentence: 'willRerunLatest' },
  { id: 'cancel', label: 'cancelOpen', action: { kind: 'cancel' }, sentence: 'willCancel' },
]

/**
 * Bulk actions on the runs a filter matches: re-run from the failed node (original or latest version) and cancel, at most 500.
 * Choosing one counts the runs first and asks for confirmation inline; nothing happens before the confirm.
 */
export default function BulkBar({ filters, meta = null, only, label }: { filters: Record<string, string>; meta?: BulkMeta; /** Just "re-run from the failed node", worded by `label`. */ only?: boolean; label?: string }) {
  const tr = useTranslations('controller.workflows.runs')
  const canWrite = useCanWrite('ecom_outreach:write')
  const [pick, setPick] = useState<(typeof ACTIONS)[number] | null>(null)
  const [preview, setPreview] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!canWrite) return null
  const body = (a: Action, confirm: boolean) => ({ filters: { ...filters, ...(meta ? { meta } : {}) }, action: a, confirm })

  async function choose(a: (typeof ACTIONS)[number]) {
    setError(null)
    setMessage(null)
    setBusy(true)
    const { ok, data } = await api<Result>(`${WF_API}/runs/bulk`, { method: 'POST', json: body(a.action, false) })
    setBusy(false)
    if (!ok) return setError(data.error || tr('bulk.countFailed'))
    setPick(a)
    setPreview(data)
  }
  async function confirm() {
    if (!pick) return
    setBusy(true)
    const { ok, data } = await api<Result>(`${WF_API}/runs/bulk`, { method: 'POST', json: body(pick.action, true) })
    setBusy(false)
    setPick(null)
    setPreview(null)
    if (!ok) return setError(data.error || tr('bulk.failed'))
    const failed = data.failed?.length ?? 0
    const values = { done: data.done ?? 0, total: data.count }
    const summary = failed
      ? tr('bulk.doneWithFailures', { ...values, failed, reasons: [...new Set(data.failed!.map(f => f.reason))].slice(0, 3).join(', ') })
      : tr('bulk.done', values)
    setMessage(data.capped ? tr('bulk.moreMatch', { summary }) : summary)
  }

  const shown = only ? ACTIONS.slice(0, 1) : ACTIONS
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="bulk-bar">
      {pick && preview ? (
        <span className="flex flex-wrap items-center gap-2" role="group" aria-label={tr('bulk.confirmAria')}>
          <span className="min-w-0 break-words text-foreground">
            {preview.count === 0 ? tr('bulk.noMatch') : `${tr(`bulk.${pick.sentence}`, { count: preview.count })}${preview.capped ? ` ${tr('bulk.capped')}` : ''}`}
          </span>
          {preview.count > 0 && <FormButton type="button" pending={busy} pendingLabel={tr('bulk.working')} onClick={confirm}>{tr('bulk.confirm', { count: preview.count })}</FormButton>}
          <FormButton type="button" variant="secondary" disabled={busy} onClick={() => { setPick(null); setPreview(null) }}>{tr('bulk.back')}</FormButton>
        </span>
      ) : (
        shown.map(a => (
          <FormButton key={a.id} type="button" variant="secondary" disabled={busy} onClick={() => choose(a)}>
            {only && label ? label : tr(`bulk.${a.label}`)}
          </FormButton>
        ))
      )}
      {message && <span role="status" className="min-w-0 break-words text-foreground-muted">{message}</span>}
      {error && <span role="alert" className="min-w-0 break-words text-red-600 dark:text-red-400">{error}</span>}
    </div>
  )
}
