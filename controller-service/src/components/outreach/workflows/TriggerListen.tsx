'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { api, btnGhost } from '@/components/admin/kit/core'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { WF_API } from './types'

interface ListenState {
  listening: boolean
  until: string | null
  sample: { body: unknown; headers: Record<string, string>; at: string } | null
  url: string
  testUrl: string
}

const POLL_MS = 2000

/**
 * The webhook trigger's test call: "Listen for a test call" opens a 2-minute window, and one POST to the test URL in that time
 * is kept as the trigger's sample (shown here) instead of starting a run. Other triggers have nothing to listen for.
 */
export default function TriggerListen({ workflowId, nodeType, disabled }: { workflowId?: string; nodeType: string; disabled?: boolean }) {
  const canWrite = useCanWrite('ecom_outreach:write')
  const tw = useTranslations('controller.workflows')
  const fmt = createFormatters(useLocale())
  const [state, setState] = useState<ListenState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const live = useRef(true)
  const webhook = nodeType === 'trigger.webhook' && !!workflowId

  const load = useCallback(async () => {
    const { ok, data } = await api<ListenState>(`${WF_API}/${workflowId}/listen`)
    if (!live.current) return
    if (ok) setState(data)
    else setError(data.error ?? tw('triggerListen.readFailed'))
  }, [workflowId, tw])

  useEffect(() => {
    live.current = true
    if (webhook) void load()
    return () => {
      live.current = false
    }
  }, [webhook, load])

  const listening = !!state?.listening
  useEffect(() => {
    if (!listening) return
    const t = setInterval(() => void load(), POLL_MS)
    return () => clearInterval(t)
  }, [listening, load])

  if (!webhook) return null

  async function toggle(on: boolean) {
    setBusy(true)
    setError(null)
    const { ok, data } = await api<ListenState>(`${WF_API}/${workflowId}/listen`, { method: on ? 'POST' : 'DELETE' })
    setBusy(false)
    if (ok) setState(data)
    else setError(data.error ?? tw('triggerListen.changeFailed'))
  }

  const off = disabled || !canWrite
  return (
    <div className="space-y-2 break-words border-t border-border-default pt-3 text-xs text-foreground-muted" data-testid="trigger-listen">
      <p className="font-semibold text-foreground">{tw('triggerListen.title')}</p>
      <p className="text-[11px]">{tw('triggerListen.help')}</p>
      {state && <p className="break-all font-mono text-[11px] text-foreground" data-testid="test-url">{state.testUrl}</p>}
      {!off && (
        <button type="button" className={btnGhost} disabled={busy} onClick={() => void toggle(!listening)}>
          {listening ? tw('triggerListen.stop') : tw('triggerListen.start')}
        </button>
      )}
      {listening && <p role="status">{tw('triggerListen.listening')}</p>}
      {state?.sample && (
        <details open data-testid="trigger-sample">
          <summary className="cursor-pointer select-none">{tw('triggerListen.sampleFrom', { time: fmt.date(state.sample.at, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }) })}</summary>
          <pre dir="ltr" className="mt-1 max-h-48 overflow-auto rounded bg-surface-secondary p-2 text-[11px] text-foreground">{JSON.stringify(state.sample.body, null, 2)}</pre>
        </details>
      )}
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
