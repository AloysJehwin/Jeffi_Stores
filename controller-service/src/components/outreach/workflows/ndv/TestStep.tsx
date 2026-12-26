'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, btnGhost } from '@/components/admin/kit/core'
import { TextArea } from '@/components/admin/kit/form'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { LogLine } from '@controller/lib/outreach/workflows/run-log'
import type { WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { portName } from '../graph-utils'
import { WF_API } from '../types'

interface TestAnswer {
  port: string | null
  output: Record<string, unknown>
  logs: LogLine[]
  error?: string
  unavailable?: string
  wait?: unknown
}

/**
 * "Test step": runs this one node of the draft in dry mode against the picked run's context (or edited JSON) and shows
 * { port, output, logs }. Sends nothing; AI nodes run for real. The output can be pinned. Mounted by the node panel's actions slot.
 */
export default function TestStep({ workflowId, node, runId, input, disabled, onPin }: { workflowId: string; node: WorkflowNode; runId: string | null; /** The input item sent when no run is picked: the pinned test data; examples are never sent. */ input?: Record<string, unknown>; disabled?: boolean; onPin?: (output: Record<string, unknown>, port?: string) => void }) {
  const t = useTranslations('controller.workflows')
  const canWrite = useCanWrite('ecom_outreach:write')
  const [scopeOpen, setScopeOpen] = useState(false)
  const [scopeText, setScopeText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [answer, setAnswer] = useState<TestAnswer | null>(null)

  async function run() {
    setError(null)
    let scope: unknown
    if (scopeOpen && scopeText.trim()) {
      try {
        scope = JSON.parse(scopeText)
        if (!scope || typeof scope !== 'object' || Array.isArray(scope)) throw new Error('not an object')
      } catch {
        return setError(t('ndv.testStep.scopeShape', { example: '{ "input": {}, "vars": {}, "nodes": {} }' }))
      }
    }
    setBusy(true)
    const { ok, data } = await api<TestAnswer>(`${WF_API}/${workflowId}/nodes/${encodeURIComponent(node.id)}/test`, { method: 'POST', json: { ...(runId ? { runId } : input ? { input } : {}), ...(scope ? { scope } : {}) } })
    setBusy(false)
    if (!ok) {
      setAnswer(null)
      return setError(data.error ?? t('ndv.testStep.failed'))
    }
    setAnswer(data)
  }

  const pinnable = !!answer && !answer.unavailable && !answer.error && answer.port !== null && !!onPin

  return (
    <div className="space-y-2" data-testid="test-step">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnGhost} disabled={disabled || !canWrite || busy} onClick={run}>
          {busy ? t('ndv.testStep.testing') : t('ndv.testStep.test')}
        </button>
        <button type="button" className={btnGhost} onClick={() => setScopeOpen(o => !o)}>
          {scopeOpen ? t('ndv.testStep.usePickedRun') : t('ndv.testStep.editInput')}
        </button>
        <span className="text-xs text-foreground-muted">{runId ? t('ndv.testStep.againstRun') : t('ndv.testStep.noRunPicked')}</span>
      </div>
      {scopeOpen && (
        <TextArea aria-label={t('ndv.testStep.inputScope')} className="min-h-24 font-mono text-xs" placeholder='{ "input": { "text": "hi" }, "vars": {}, "nodes": {} }' value={scopeText} onChange={e => setScopeText(e.target.value)} />
      )}
      {error && (
        <p role="alert" className="break-words text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {answer && (
        <div className="space-y-2 break-words rounded-lg border border-border-default bg-surface-secondary p-2 text-xs" aria-label={t('ndv.testStep.result')}>
          {answer.unavailable ? (
            <p className="text-foreground-secondary">{answer.unavailable}</p>
          ) : (
            <>
              <p className="text-foreground">
                {t.rich('ndv.testStep.exit', { port: answer.port != null ? portName(node, answer.port, t) : answer.wait ? t('ndv.testStep.waits') : t('ndv.testStep.none'), b: chunks => <strong>{chunks}</strong> })}
                {answer.error ? <span className="ms-2 text-red-600 dark:text-red-400">{answer.error}</span> : null}
              </p>
              <pre dir="ltr" className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-foreground">{JSON.stringify(answer.wait ? { ...answer.output, wait: answer.wait } : answer.output, null, 2)}</pre>
              {answer.logs.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-foreground-muted">{t('ndv.testStep.logLines', { count: answer.logs.length })}</summary>
                  <ul className="mt-1 space-y-0.5 font-mono">
                    {answer.logs.map((l, i) => (
                      <li key={i} className={l.level === 'error' ? 'text-red-600 dark:text-red-400' : l.level === 'warn' ? 'text-amber-700 dark:text-amber-300' : 'text-foreground-secondary'}>
                        {l.message}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {pinnable && (
                <button type="button" className={btnGhost} disabled={disabled || !canWrite} onClick={() => onPin!(answer.output, answer.port ?? undefined)}>
                  {t('ndv.testStep.pin')}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
