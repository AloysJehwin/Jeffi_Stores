'use client'

import { useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, btnPrimary, Tabs } from '@/components/admin/kit/core'
import { FileButton, fieldInputCls } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import { Card } from '@/components/admin/kit/layout'
import Toggle from '@/components/ui/Toggle'
import DatePicker from '@/components/ui/DatePicker'
import DateTimePicker from '@/components/ui/DateTimePicker'
import { useActionToast } from '@/components/admin/kit/toast'
import { REF_TYPES, type InputSpec } from '@controller/lib/outreach/agent/types'
import { API, LANGUAGE_LABEL } from './shared'
import { useOutreachText } from './outreach-text'

type Mode = 'form' | 'import' | 'api' | 'test'
// i18n-keys: controller.console.outreach.addJobs.*
const MODES: { id: Mode; key: string }[] = [
  { id: 'form', key: 'outreach.addJobs.modeForm' },
  { id: 'import', key: 'outreach.addJobs.modeImport' },
  { id: 'api', key: 'outreach.addJobs.modeApi' },
  { id: 'test', key: 'outreach.addJobs.modeTest' },
]

// i18n-keys: controller.console.outreach.refHint.*
const REF_HINT: Record<string, string> = {
  order_ref: 'outreach.refHint.orderRef',
  checkout_ref: 'outreach.refHint.checkoutRef',
  product_ref: 'outreach.refHint.productRef',
  customer_ref: 'outreach.refHint.customerRef',
}

const SAMPLE: Record<string, unknown> = {
  phone: '+919876543210', text: 'text', email: 'name@example.com', number: 1, money: 499, date: '2026-12-01', datetime: '2026-12-01T10:00:00+05:30',
  url: 'https://example.com', boolean: true, language: 'en', order_ref: '1001', checkout_ref: 'cart:<user id>', product_ref: '<product id>', customer_ref: '<customer id>',
}
const sampleOf = (s: InputSpec) => (s.type === 'enum' ? s.enum?.[0] ?? 'value' : SAMPLE[s.type] ?? 'value')
const ROLE_NOTE = (s: InputSpec) => (s.role === 'contact' ? 'outreach.addJobs.roleContact' : s.role === 'name' ? 'outreach.addJobs.roleName' : s.role === 'language' ? 'outreach.addJobs.roleLanguage' : null)

/** Parses the first line of a CSV (quote-aware). XLSX headers cannot be read here. */
function csvHeaders(text: string): string[] {
  const line = text.replace(/^﻿/, '').split(/\r?\n/)[0] ?? ''
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === ',' || c === ';' || c === '\t') { out.push(cur.trim()); cur = '' }
    else cur += c
  }
  out.push(cur.trim())
  return out.filter(Boolean)
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

type RowResult = { ok: boolean; created: boolean; jobId?: string; errors: string[] }

/** The inputs rendered as a form: phone, text, datetime, enum -> select, boolean -> checkbox, refs -> text with a hint. */
function InputsForm({ inputs, submitLabel, busy, disabled, withDue, onSubmit }: {
  inputs: Record<string, InputSpec>
  submitLabel: string
  busy: boolean
  disabled: boolean
  withDue?: boolean
  onSubmit: (inputs: Record<string, unknown>, dueAt?: string) => void
}) {
  const tx = useTranslations('controller.console')
  const [vals, setVals] = useState<Record<string, string | boolean>>({})
  const [due, setDue] = useState('')
  const entries = Object.entries(inputs)
  const set = (k: string, v: string | boolean) => setVals(cur => ({ ...cur, [k]: v }))
  const missing = entries.filter(([k, s]) => s.required && s.type !== 'boolean' && !String(vals[k] ?? '').trim()).map(([k]) => k)

  function submit() {
    const out: Record<string, unknown> = {}
    for (const [k, s] of entries) {
      const v = vals[k]
      if (s.type === 'boolean') {
        if (v) out[k] = true
      } else if (typeof v === 'string' && v.trim()) {
        out[k] = s.type === 'datetime' ? new Date(v).toISOString() : s.type === 'number' || s.type === 'money' ? Number(v) : v.trim()
      }
    }
    onSubmit(out, due ? new Date(due).toISOString() : undefined)
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {entries.map(([k, s]) => {
          const label = (
            <span className="flex min-h-5 flex-wrap items-center gap-1.5">
              <span className="font-mono">{k}</span>
              {s.required && <Badge tone="blue">{tx('outreach.mapping.required')}</Badge>}
            </span>
          )
          const note = ROLE_NOTE(s)
          const refHint = REF_TYPES.includes(s.type) && REF_HINT[s.type] ? tx(REF_HINT[s.type]) : null
          const hint = s.description || (note ? tx(note) : null) || refHint
          let field: React.ReactNode
          if (s.type === 'boolean')
            field = (
              <div className="flex h-control items-center">
                <Toggle label={tx('outreach.addJobs.yes')} checked={!!vals[k]} onChange={v => set(k, v)} />
              </div>
            )
          else if (s.type === 'enum')
            field = (
              <AdminSelect ariaLabel={k} className="w-full" value={String(vals[k] ?? '')} onChange={v => set(k, v)} placeholder={tx('outreach.addJobs.choose')} options={[{ value: '', label: tx('outreach.addJobs.choose') }, ...(s.enum ?? []).map(o => ({ value: o, label: o }))]} />
            )
          else if (s.type === 'language')
            field = (
              <AdminSelect ariaLabel={k} className="w-full" value={String(vals[k] ?? '')} onChange={v => set(k, v)} placeholder={tx('outreach.addJobs.choose')} options={[{ value: '', label: tx('outreach.addJobs.choose') }, ...Object.entries(LANGUAGE_LABEL).map(([c, l]) => ({ value: c, label: l }))]} />
            )
          else {
            const type = s.type === 'number' || s.type === 'money' ? 'number' : s.type === 'email' ? 'email' : s.type === 'url' ? 'url' : 'text'
            field = s.type === 'datetime' ? (
              <DateTimePicker value={String(vals[k] ?? '')} onChange={v => set(k, v)} placeholder={refHint ?? undefined} />
            ) : s.type === 'date' ? (
              <DatePicker value={String(vals[k] ?? '')} onChange={v => set(k, v)} placeholder={refHint ?? undefined} />
            ) : (
              <input
                className={fieldInputCls}
                type={type}
                inputMode={s.type === 'phone' ? 'tel' : undefined}
                placeholder={s.type === 'phone' ? '+91…' : refHint ?? undefined}
                value={String(vals[k] ?? '')}
                onChange={e => set(k, e.target.value)}
              />
            )
          }
          return (
            <label key={k} className="text-xs text-foreground-muted space-y-1 block">
              {label}
              {field}
              {hint && <span className="block">{hint}</span>}
            </label>
          )
        })}
        {withDue && (
          <label className="text-xs text-foreground-muted space-y-1 block">
            <span className="block">{tx('outreach.addJobs.startAt')}</span>
            <DateTimePicker value={due} onChange={setDue} />
            <span className="block">{tx('outreach.addJobs.startAtHint')}</span>
          </label>
        )}
      </div>
      <button type="button" className={btnPrimary} disabled={disabled || busy || !!missing.length} onClick={submit}>
        {busy ? tx('outreach.addJobs.working') : submitLabel}
      </button>
      {!!missing.length && <p className="text-xs text-foreground-muted">{tx('outreach.addJobs.fillIn', { fields: missing.join(', ') })}</p>}
    </div>
  )
}

function ResultLine({ r, onOpenJob }: { r: RowResult; onOpenJob: (id: string) => void }) {
  const tx = useTranslations('controller.console')
  return (
    <div role="status" className="rounded-lg bg-surface-secondary p-3 text-sm space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        {r.errors.length ? <Badge tone="red">{tx('outreach.addJobs.failed')}</Badge> : r.created ? <Badge tone="green">{tx('outreach.addJobs.created')}</Badge> : <Badge tone="amber">{tx('outreach.addJobs.duplicate')}</Badge>}
        {r.jobId && (
          <button type="button" className="text-xs text-accent-500 hover:underline max-md:min-h-11" onClick={() => onOpenJob(r.jobId!)}>
            {tx('outreach.addJobs.openJob')}
          </button>
        )}
      </div>
      {r.errors.map((e, i) => (
        <p key={i} className="break-words text-xs text-red-600 dark:text-red-400">{e}</p>
      ))}
      {!r.errors.length && !r.created && <p className="text-xs text-foreground-muted">{tx('outreach.addJobs.duplicateNote')}</p>}
    </div>
  )
}

function ImportPanel({ agentId, inputs, disabled, onCreated }: { agentId: string; inputs: Record<string, InputSpec>; disabled: boolean; onCreated: () => void }) {
  const tx = useTranslations('controller.console')
  const toast = useActionToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [headers, setHeaders] = useState<string[]>([])
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<{ created: number; duplicates: number; failed: { row: number; errors: string[] }[] } | null>(null)
  const entries = Object.entries(inputs)
  const isCsv = !!file && /\.(csv|txt)$/i.test(file.name)
  const missing = entries.filter(([k, s]) => s.required && !mapping[k]?.trim()).map(([k]) => k)

  async function pick(f: File | undefined) {
    setOut(null)
    setFile(f ?? null)
    setHeaders([])
    setMapping({})
    if (!f) return
    if (/\.(csv|txt)$/i.test(f.name)) {
      const hs = csvHeaders(await f.slice(0, 64 * 1024).text())
      setHeaders(hs)
      setMapping(Object.fromEntries(entries.flatMap(([k]) => { const m = hs.find(h => norm(h) === norm(k)); return m ? [[k, m]] : [] })))
    }
  }

  function sample() {
    const url = URL.createObjectURL(new Blob([`${entries.map(([k]) => k).join(',')}\n${entries.map(([, s]) => String(sampleOf(s))).join(',')}\n`], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'jobs-template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function run() {
    if (!file) return
    setBusy(true)
    const fd = new FormData()
    fd.set('file', file)
    fd.set('mapping', JSON.stringify(Object.fromEntries(Object.entries(mapping).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()]))))
    const { ok, data } = await api<{ created: number; duplicates: number; failed: { row: number; errors: string[] }[] }>(`${API}/agents/${agentId}/jobs/import`, { method: 'POST', body: fd })
    setBusy(false)
    if (!ok) return toast.error(data.error || tx('outreach.addJobs.importFailed'))
    setOut(data)
    if (data.created) onCreated()
    toast.success(tx('outreach.addJobs.imported', { created: String(data.created), duplicates: String(data.duplicates), failed: String(data.failed.length) }))
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <FileButton ref={fileRef} aria-label={tx('outreach.addJobs.jobsFile')} label={tx('outreach.addJobs.chooseFile')} accept=".csv,.xlsx,.xls,text/csv" disabled={disabled} showName onFile={pick} />
        <button type="button" className={btnGhost} onClick={sample}>
          {tx('outreach.file.downloadCsv')}
        </button>
      </div>
      {file && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{tx('outreach.addJobs.mapColumns')}</h3>
          {!isCsv && <p className="text-xs text-foreground-muted">{tx('outreach.addJobs.excelNote')}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {entries.map(([k, s]) => (
              <label key={k} className="text-xs text-foreground-muted space-y-1 block">
                <span className="flex min-h-5 flex-wrap items-center gap-1.5">
                  <span className="font-mono">{k}</span>
                  {s.required && <Badge tone="blue">{tx('outreach.mapping.required')}</Badge>}
                </span>
                {isCsv && headers.length ? (
                  <AdminSelect ariaLabel={tx('outreach.mapping.columnFor', { name: k })} className="w-full" value={mapping[k] ?? ''} onChange={v => setMapping(m => ({ ...m, [k]: v }))} options={[{ value: '', label: s.required ? tx('outreach.mapping.choose') : tx('outreach.mapping.skip') }, ...headers.map(h => ({ value: h, label: h }))]} />
                ) : (
                  <input className={fieldInputCls} placeholder={s.required ? tx('outreach.addJobs.columnHeader') : tx('outreach.addJobs.columnHeaderOptional')} value={mapping[k] ?? ''} onChange={e => setMapping(m => ({ ...m, [k]: e.target.value }))} />
                )}
              </label>
            ))}
          </div>
          <button type="button" className={btnPrimary} disabled={disabled || busy || !!missing.length} onClick={run}>
            {busy ? tx('outreach.file.importing') : tx('outreach.addJobs.importJobs')}
          </button>
          {!!missing.length && <p className="text-xs text-foreground-muted">{tx('outreach.addJobs.map', { fields: missing.join(', ') })}</p>}
        </div>
      )}
      {out && (
        <div role="status" className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="green">{tx('outreach.addJobs.createdCount', { count: String(out.created) })}</Badge>
            <Badge tone="amber">{tx('outreach.addJobs.duplicatesCount', { count: String(out.duplicates) })}</Badge>
            <Badge tone={out.failed.length ? 'red' : 'muted'}>{tx('outreach.addJobs.failedCount', { count: String(out.failed.length) })}</Badge>
          </div>
          {!!out.failed.length && (
            <div className="max-h-64 overflow-auto rounded-lg border border-border-default">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-start text-foreground-muted border-b border-border-default [&>th]:font-medium">
                    <th className="px-3 py-1.5">{tx('outreach.addJobs.row')}</th>
                    <th className="px-3 py-1.5">{tx('outreach.addJobs.errors')}</th>
                  </tr>
                </thead>
                <tbody>
                  {out.failed.map(f => (
                    <tr key={f.row} className="border-t border-border-default/60 align-top">
                      <td className="px-3 py-1.5 tabular-nums">{f.row}</td>
                      <td className="px-3 py-1.5 text-red-600 [overflow-wrap:anywhere] dark:text-red-400">{f.errors.join('; ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function ApiPanel({ agentId, inputs }: { agentId: string; inputs: Record<string, InputSpec> }) {
  const tx = useTranslations('controller.console')
  const toast = useActionToast()
  const url = `${typeof window === 'undefined' ? '' : window.location.origin}${API}/agents/${agentId}/jobs`
  const body = useMemo(
    () => JSON.stringify({ rows: [{ inputs: Object.fromEntries(Object.entries(inputs).map(([k, s]) => [k, sampleOf(s)])), dueAt: '2026-12-01T10:00:00+05:30' }] }, null, 2),
    [inputs]
  )
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(tx('outreach.clipboard.copied'))
    } catch {
      toast.error(tx('outreach.clipboard.failed'))
    }
  }
  return (
    <div className="space-y-3 text-sm">
      <p className="text-foreground-muted">{tx('outreach.addJobs.apiNote')}</p>
      <div className="flex flex-wrap items-center gap-2">
        {/* i18n-ignore: HTTP method */}
        <Badge tone="blue">POST</Badge>
        <code dir="ltr" className="min-w-0 break-all text-xs">{url}</code>
        <button type="button" className={btnGhost} onClick={() => copy(url)}>{tx('outreach.clipboard.copyUrl')}</button>
      </div>
      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs text-foreground-muted">{tx('outreach.addJobs.sampleBody')}</span>
          <button type="button" className={btnGhost} onClick={() => copy(body)}>{tx('outreach.clipboard.copy')}</button>
        </div>
        <pre dir="ltr" aria-label={tx('outreach.addJobs.sampleBody')} className="max-h-72 overflow-auto rounded-lg bg-surface-secondary p-3 text-xs font-mono whitespace-pre-wrap break-words">{body}</pre>
      </div>
      <pre dir="ltr" aria-label={tx('outreach.addJobs.sampleResponse')} className="rounded-lg bg-surface-secondary p-3 text-xs font-mono whitespace-pre-wrap">{`{ "results": [ { "ok": true, "created": true, "jobId": "…", "errors": [] } ] }`}</pre>
    </div>
  )
}

export default function AddJobs({ agentId, agentStatus, inputs, canWrite: canWriteProp, onCreated, onOpenJob }: {
  agentId: string
  agentStatus: string
  inputs: Record<string, InputSpec>
  canWrite: boolean
  onCreated: () => void
  onOpenJob: (id: string) => void
}) {
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  const toast = useActionToast()
  const [mode, setMode] = useState<Mode>('form')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<RowResult | null>(null)
  const hasInputs = Object.keys(inputs).length > 0
  const live = agentStatus === 'active'
  // A draft or paused agent only takes test jobs.
  // Gated here as well as by the parent: every job this panel creates is a write.
  const canWrite = useCanWrite('ecom_outreach:write') && canWriteProp
  const disabled = !canWrite || !live

  async function post(path: string, inputsBody: Record<string, unknown>, dueAt?: string) {
    setBusy(true)
    setResult(null)
    const test = path === 'jobs/test'
    const { ok, data } = await api<{ results?: RowResult[]; jobId?: string; created?: boolean; errors?: string[] }>(`${API}/agents/${agentId}/${path}`, {
      method: 'POST',
      json: test ? { inputs: inputsBody } : { inputs: inputsBody, ...(dueAt ? { dueAt } : {}) },
    })
    setBusy(false)
    if (test) {
      if (!ok) return setResult({ ok: false, created: false, errors: [data.error || tx('outreach.addJobs.testFailed')] })
      setResult({ ok: true, created: !!data.created, jobId: data.jobId, errors: [] })
      onCreated()
      return toast.success(tx('outreach.addJobs.testCreated'))
    }
    if (!ok) return setResult({ ok: false, created: false, errors: [data.error || tx('outreach.addJobs.createFailed')] })
    const r = data.results?.[0] ?? { ok: false, created: false, errors: [tx('outreach.addJobs.noResult')] }
    setResult(r)
    if (r.created) {
      onCreated()
      toast.success(tx('outreach.addJobs.jobCreated'))
    }
  }

  return (
    <Card title={tx('outreach.addJobs.title')} hint={tx('outreach.addJobs.hint')}>
      <div className="space-y-4">
        {!hasInputs && <p className="text-sm text-amber-700 dark:text-amber-400">{tx('outreach.addJobs.noInputs')}</p>}
        {!live && <p className="text-sm text-foreground-muted">{tx('outreach.addJobs.notLive', { status: text.agentState(agentStatus) })}</p>}
        <div role="group" aria-label={tx('outreach.addJobs.how')}>
          <Tabs tabs={MODES.map(m => ({ id: m.id, label: tx(m.key) }))} value={mode} onChange={m => { setMode(m); setResult(null) }} />
        </div>

        {hasInputs && mode === 'form' && (
          <>
            <InputsForm key="form" inputs={inputs} submitLabel={tx('outreach.addJobs.addJob')} busy={busy} disabled={disabled} withDue onSubmit={(i, d) => post('jobs', i, d)} />
            {result && <ResultLine r={result} onOpenJob={onOpenJob} />}
          </>
        )}
        {hasInputs && mode === 'import' && <ImportPanel agentId={agentId} inputs={inputs} disabled={disabled} onCreated={onCreated} />}
        {hasInputs && mode === 'api' && <ApiPanel agentId={agentId} inputs={inputs} />}
        {hasInputs && mode === 'test' && (
          <>
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
              <Badge tone="amber">{tx('outreach.addJobs.testBadge')}</Badge>{' '}
              <span className="text-foreground">{tx('outreach.addJobs.testNote')}</span>
            </div>
            <InputsForm key="test" inputs={inputs} submitLabel={tx('outreach.addJobs.createTest')} busy={busy} disabled={!canWrite} onSubmit={i => post('jobs/test', i)} />
            {result && <ResultLine r={result} onOpenJob={onOpenJob} />}
          </>
        )}
      </div>
    </Card>
  )
}
