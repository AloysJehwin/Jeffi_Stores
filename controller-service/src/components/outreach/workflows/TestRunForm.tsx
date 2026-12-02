'use client'

import { useEffect, useState } from 'react'
import { api, Badge, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import Select from '@/components/ui/Select'
import { missingFields, setTestValue, testValue, type RunInputField, type TestRunData } from './run-inputs'
import { WF_API, type Audience } from './types'

const OUTREACH_API = '/api/admin/ecom/outreach'

/**
 * A test carries exactly what a real run gets from its source: every required field is required here too. The call goes
 * only to one of the program's test numbers.
 */
export default function TestRunForm({ workflowId, audience, disabled, onStarted }: { workflowId: string; audience?: Audience; disabled?: boolean; onStarted?: (runId: string) => void }) {
  const toast = useActionToast()
  const [fields, setFields] = useState<RunInputField[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [numbers, setNumbers] = useState<string[]>([])
  const [data, setData] = useState<TestRunData>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    api<{ fields: RunInputField[] }>(`${WF_API}/${workflowId}/runs/inputs`).then(({ ok, data }) => {
      if (!live) return
      if (ok) setFields(data.fields)
      else setError(data.error || 'Could not load the fields a run needs')
    })
    return () => {
      live = false
    }
  }, [workflowId])
  useEffect(() => {
    let live = true
    api<{ state: { test_numbers: string[] } }>(`${OUTREACH_API}/program?program=${audience === 'shopper' ? 'store' : 'showcase-offer'}`).then(({ ok, data }) => {
      if (!live || !ok) return
      const n = data.state?.test_numbers ?? []
      setNumbers(n)
      setData(d => (d.phone || !n.length ? d : { ...d, phone: n[0] }))
    })
    return () => {
      live = false
    }
  }, [audience])

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!fields) return <div className="h-24 animate-pulse rounded-xl border border-border-default bg-surface-elevated" />

  const missing = missingFields(fields, data)

  async function submit() {
    setBusy(true)
    const { ok, data: out } = await api<{ run: { id: string } }>(`${WF_API}/${workflowId}/runs`, { method: 'POST', json: { test: { phone: data.phone ?? '', contact: data.contact ?? {}, triggerData: data.triggerData ?? {} } } })
    setBusy(false)
    if (!ok) return toast.error(out.error || 'Could not start the test run')
    toast.success('Test run started')
    onStarted?.(out.run.id)
  }

  return (
    <Card title="Test run" hint="Runs the published version for real, but only to one of the program's test numbers. Fill in everything a real run carries from its source.">
      {!fields.length && <p className="mb-3 text-sm text-foreground-muted">This workflow needs no extra fields.</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(f => {
          const label = (
            <span className="flex flex-wrap items-center gap-1.5">
              <span>{f.label}</span>
              <span className="font-mono text-[10px]">{f.path}</span>
              {f.required && <Badge tone="blue">Required</Badge>}
            </span>
          )
          const v = String(testValue(data, f.path, f.source) ?? '')
          return (
            <label key={f.path} className="block space-y-1 text-xs text-foreground-muted">
              {label}
              {f.path === 'phone' && numbers.length > 0 ? (
                <Select aria-label={f.label} className="w-full" value={v} onChange={x => setData(d => setTestValue(d, f.path, x, f.source))} options={numbers.map(n => ({ value: n, label: n }))} />
              ) : (
                <input aria-label={f.label} className={inputCls} inputMode={f.path === 'phone' ? 'tel' : undefined} placeholder={f.path === 'phone' ? '+91…' : undefined} value={v} onChange={e => setData(d => setTestValue(d, f.path, e.target.value, f.source))} />
              )}
            </label>
          )
        })}
      </div>
      {!numbers.length && <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">No test numbers yet. Add one on the Program tab first.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={btnPrimary} disabled={disabled || busy || !!missing.length} onClick={submit}>
          {busy ? 'Starting…' : 'Start test run'}
        </button>
        {!!missing.length && <p className="text-xs text-foreground-muted">{`Fill in: ${missing.map(m => m.path).join(', ')}`}</p>}
      </div>
    </Card>
  )
}
