'use client'

import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Plus, Trash2, X } from 'lucide-react'
import { Badge, btnGhost, inputCls } from '@/components/admin/kit/core'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { NumberInput } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import { CALLABLE_INPUT_TYPES, type CallableInput } from '@controller/lib/outreach/workflows/node-manifest/callable'
import { nodeSpec, OWNER_TRIGGER_EVENTS, STORE_TRIGGER_EVENTS, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import type { NodeRetry, NodeSettings, WorkflowNode } from '@controller/lib/outreach/workflows/types'
import ConditionsField from './fields/ConditionsField'
import { CATEGORY_LABEL, isTrigger, TEMPLATE_PATHS } from './graph-utils'
import TriggerListen from './TriggerListen'
import ExpressionInput from './ndv/ExpressionInput'
import NodeDataPanel from './ndv/NodeDataPanel'
import { NdvContext, scopeOfSample, tokenFor, type NdvCtx, type NdvTarget } from './ndv/data'
import { useSample } from './ndv/useSample'
import type { Options } from './types'

interface PickOption {
  value: string
  label: string
  hint?: string
}

/** A field with its dropdown attached: type to filter, pick to set. The chosen label shows while it is not focused. */
export function SearchPicker({ value, options, onChange, placeholder, label, disabled, clearable }: {
  value: string
  options: PickOption[]
  onChange: (v: string) => void
  placeholder?: string
  label: string
  disabled?: boolean
  clearable?: boolean
}) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const listId = useId()
  const chosen = options.find(o => o.value === value)
  const shown = open ? q : chosen?.label ?? (value ? `${value} (not available)` : '')
  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? options.filter(o => o.label.toLowerCase().includes(t) || o.value.toLowerCase().includes(t)) : options
  }, [options, q])
  return (
    <div className="relative">
      <input
        aria-label={label}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        className={`${inputCls} ${clearable && value ? 'pr-8' : ''}`}
        placeholder={placeholder ?? 'Search…'}
        disabled={disabled}
        value={shown}
        onFocus={() => {
          setQ('')
          setOpen(true)
        }}
        onChange={e => setQ(e.target.value)}
        onBlur={() => setOpen(false)}
      />
      {clearable && value && !disabled && (
        <button type="button" aria-label={`Clear ${label}`} className="absolute right-2 top-1/2 -translate-y-1/2 text-foreground-muted hover:text-foreground" onMouseDown={e => e.preventDefault()} onClick={() => onChange('')}>
          <X size={14} />
        </button>
      )}
      {open && (
        <ul id={listId} role="listbox" className="absolute left-0 right-0 z-20 mt-1 max-h-52 overflow-auto rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
          {list.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">Nothing matches</li>}
          {list.map(o => (
            <li key={o.value} role="option" aria-selected={o.value === value}>
              <button
                type="button"
                className={`block w-full px-3 py-1.5 text-left text-sm hover:bg-surface-secondary ${o.value === value ? 'font-medium text-foreground' : 'text-foreground-secondary'}`}
                onMouseDown={e => e.preventDefault()}
                onClick={() => {
                  onChange(o.value)
                  setOpen(false)
                }}
              >
                {o.label}
                {o.hint && <span className="ml-2 text-xs text-foreground-muted">{o.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function LabelsField({ value, onChange, disabled, label }: { value: string[]; onChange: (v: string[]) => void; disabled?: boolean; label: string }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const t = draft.trim()
    if (t && !value.includes(t)) onChange([...value, t])
    setDraft('')
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {value.map(l => (
          <span key={l} className="inline-flex items-center gap-1 rounded bg-surface-secondary px-1.5 py-0.5 text-xs text-foreground">
            {l}
            {!disabled && (
              <button type="button" aria-label={`Remove ${l}`} className="text-foreground-muted hover:text-foreground" onClick={() => onChange(value.filter(x => x !== l))}>
                <X size={12} />
              </button>
            )}
          </span>
        ))}
      </div>
      <input
        aria-label={`Add to ${label}`}
        className={inputCls}
        placeholder="Type and press Enter"
        disabled={disabled}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault()
            add()
          }
        }}
        onBlur={add}
      />
    </div>
  )
}

type Pair = { k: string; v: string }
const toPairs = (v: unknown): Pair[] => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v as Record<string, unknown>).map(([k, x]) => ({ k, v: x == null ? '' : String(x) })) : [])

function ArgsField({ value, onChange, disabled, label, valueHint = 'value or {{template}}' }: { value: unknown; onChange: (v: Record<string, string>) => void; disabled?: boolean; label: string; valueHint?: string }) {
  const [rows, setRows] = useState<Pair[]>(() => toPairs(value))
  const push = (next: Pair[]) => {
    setRows(next)
    onChange(Object.fromEntries(next.filter(r => r.k.trim()).map(r => [r.k.trim(), r.v])))
  }
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          <input aria-label={`${label} name ${i + 1}`} className={`${inputCls} !w-2/5 min-w-0`} placeholder="name" disabled={disabled} value={r.k} onChange={e => push(rows.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} />
          <input aria-label={`${label} value ${i + 1}`} className={`${inputCls} min-w-0 flex-1`} placeholder={valueHint} disabled={disabled} value={r.v} onChange={e => push(rows.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)))} />
          {!disabled && <IconButton icon={X} label="Remove row" size="sm" onClick={() => push(rows.filter((_, j) => j !== i))} />}
        </div>
      ))}
      {!disabled && (
        <button type="button" className={`${btnGhost} !h-7 text-xs`} onClick={() => push([...rows, { k: '', v: '' }])}>
          <Plus size={12} /> Add row
        </button>
      )}
    </div>
  )
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** A callable workflow's inputs: a name, a type, whether it is required and a hint for whoever calls it. */
function InputsField({ value, onChange, disabled, label }: { value: unknown; onChange: (v: CallableInput[]) => void; disabled?: boolean; label: string }) {
  const rows = (Array.isArray(value) ? value : []).filter(isRecord).map(x => ({ name: String(x.name ?? ''), type: (CALLABLE_INPUT_TYPES as readonly string[]).includes(String(x.type)) ? (x.type as CallableInput['type']) : 'text', required: x.required === true, description: String(x.description ?? '') }))
  const push = (next: typeof rows) => onChange(next.map(r => ({ name: r.name, type: r.type, ...(r.required ? { required: true } : {}), ...(r.description ? { description: r.description } : {}) })))
  const patch = (i: number, p: Partial<(typeof rows)[number]>) => push(rows.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="space-y-1.5 rounded-lg border border-border-default p-2">
          <div className="flex items-center gap-2">
            <input aria-label={`${label} name ${i + 1}`} className={`${inputCls} min-w-0 flex-1`} placeholder="name" disabled={disabled} value={r.name} onChange={e => patch(i, { name: e.target.value })} />
            <AdminSelect ariaLabel={`${label} type ${i + 1}`} className="w-28" disabled={disabled} value={r.type} onChange={v => patch(i, { type: v as CallableInput['type'] })} options={CALLABLE_INPUT_TYPES.map(t => ({ value: t, label: t }))} />
            {!disabled && <IconButton icon={X} label="Remove input" size="sm" onClick={() => push(rows.filter((_, j) => j !== i))} />}
          </div>
          <input aria-label={`${label} hint ${i + 1}`} className={inputCls} placeholder="what the caller should give" disabled={disabled} value={r.description} onChange={e => patch(i, { description: e.target.value })} />
          <Toggle checked={r.required} onChange={v => patch(i, { required: v })} disabled={disabled} label={`${label} ${i + 1} required`} />
        </div>
      ))}
      {!disabled && (
        <button type="button" className={`${btnGhost} !h-7 text-xs`} onClick={() => push([...rows, { name: '', type: 'text', required: false, description: '' }])}>
          <Plus size={12} /> Add input
        </button>
      )}
    </div>
  )
}

/** One field for each input the chosen workflow declares; the required ones are marked. Filled with a {{template}} or an expression. */
function WorkflowInputsField({ value, onChange, options, workflowId, disabled, label }: { value: unknown; onChange: (v: Record<string, string>) => void; options: Options; workflowId: string; disabled?: boolean; label: string }) {
  const chosen = (options.workflows ?? []).find(w => w.id === workflowId)
  const mapped = isRecord(value) ? value : {}
  if (!workflowId) return <p className="text-[11px]">Pick a workflow first.</p>
  const inputs = chosen?.inputs ?? []
  if (!inputs.length) return <p className="text-[11px]">This workflow does not declare inputs, so it gets this run&apos;s trigger data.</p>
  const set = (name: string, v: string) => onChange(Object.fromEntries(Object.entries({ ...mapped, [name]: v }).filter(([, x]) => x !== '' && x != null).map(([k, x]) => [k, String(x)])))
  return (
    <div className="space-y-2">
      {inputs.map(i => (
        <label key={i.name} className="block space-y-1 text-xs text-foreground-muted">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono">{i.name}</span>
            <span className="text-[11px]">{i.type}</span>
            {i.required && <Badge tone="blue">Required</Badge>}
          </span>
          <input aria-label={`${label} ${i.name}`} className={inputCls} disabled={disabled} placeholder="{{contact.name}} or {{= expression}}" value={mapped[i.name] == null ? '' : String(mapped[i.name])} onChange={e => set(i.name, e.target.value)} />
          {i.description && <span className="block text-[11px]">{i.description}</span>}
        </label>
      ))}
    </div>
  )
}

/** Several agents for a router or a team: chips for the chosen ones and a dropdown to add more. Stores slugs (ids when an agent has none). */
export function AgentsField({ value, onChange, options, audience, disabled, label }: { value: unknown; onChange: (v: string[]) => void; options: Options; audience?: string; disabled?: boolean; label: string }) {
  const selected = Array.isArray(value) ? (value as unknown[]).filter((x): x is string => typeof x === 'string') : []
  const refOf = (a: Options['agents'][number]) => a.slug ?? a.id
  const titleOf = (ref: string) => options.agents.find(a => refOf(a) === ref || a.id === ref)?.title ?? `${ref} (not available)`
  const pool = options.agents.filter(a => (!audience || a.audience === audience) && !selected.includes(refOf(a)))
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {selected.map(ref => (
          <span key={ref} className="inline-flex items-center gap-1 rounded bg-surface-secondary px-1.5 py-0.5 text-xs text-foreground">
            {titleOf(ref)}
            {!disabled && (
              <button type="button" aria-label={`Remove ${titleOf(ref)}`} className="text-foreground-muted hover:text-foreground" onClick={() => onChange(selected.filter(x => x !== ref))}>
                <X size={12} />
              </button>
            )}
          </span>
        ))}
      </div>
      {!disabled && <SearchPicker label={`Add to ${label}`} value="" options={pool.map(a => ({ value: refOf(a), label: a.title, hint: a.status === 'active' ? undefined : a.status }))} onChange={v => v && onChange([...selected, v])} placeholder="Add an agent…" />}
    </div>
  )
}

/** Several of a field's options: a pill per option that toggles. Stored as the chosen values in the options' order. */
export function MultiSelectField({ value, onChange, options, disabled, label }: { value: unknown; onChange: (v: string[]) => void; options: readonly { value: string; label: string }[]; disabled?: boolean; label: string }) {
  const chosen = new Set(Array.isArray(value) ? (value as unknown[]).filter((x): x is string => typeof x === 'string') : [])
  const toggle = (v: string) => {
    const next = new Set(chosen)
    if (next.has(v)) next.delete(v)
    else next.add(v)
    onChange(options.filter(o => next.has(o.value)).map(o => o.value))
  }
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          aria-pressed={chosen.has(o.value)}
          disabled={disabled}
          className={`rounded border px-2 py-0.5 text-xs disabled:opacity-60 ${chosen.has(o.value) ? 'border-foreground bg-surface-secondary font-medium text-foreground' : 'border-border-default text-foreground-secondary hover:text-foreground'}`}
          onClick={() => toggle(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** A date and time: type it (or a {{template}}), or pick it. A picked time is India time. */
function DateTimeField({ value, onChange, disabled, label }: { value: string; onChange: (v: string) => void; disabled?: boolean; label: string }) {
  const naive = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input aria-label={label} className={`${inputCls} min-w-0 flex-1 basis-40`} disabled={disabled} placeholder="2026-12-25T10:00 or {{vars.when}}" value={value} onChange={e => onChange(e.target.value)} />
      <input aria-label={`${label} picker`} type="datetime-local" className={`${inputCls} !w-auto`} disabled={disabled} value={naive ? value : ''} onChange={e => onChange(e.target.value)} />
    </div>
  )
}

/** Paths a templated field can read; a chip appends its path to the value. */
export function TemplateHint({ nodeIds, onInsert, disabled }: { nodeIds: string[]; onInsert: (path: string) => void; disabled?: boolean }) {
  const paths = [...TEMPLATE_PATHS, ...nodeIds.slice(0, 6).map(id => `{{nodes.${id}.}}`)]
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1" data-testid="template-hint">
      <span className="text-[11px] text-foreground-muted">Insert:</span>
      {paths.map(p => (
        <button key={p} type="button" disabled={disabled} className="rounded bg-surface-secondary px-1.5 py-0.5 font-mono text-[10px] text-foreground-secondary hover:text-foreground disabled:opacity-50" onClick={() => onInsert(p)}>
          {p}
        </button>
      ))}
    </div>
  )
}

/** One manifest field as the control its kind calls for. */
export function FieldInput({ spec, value, onChange, options, audience, nodeIds = [], disabled, config }: {
  spec: FieldSpec
  value: unknown
  onChange: (v: unknown) => void
  options: Options
  audience?: string
  nodeIds?: string[]
  disabled?: boolean
  /** The node's whole config, for a field that depends on another (workflow_inputs reads workflowId). */
  config?: Record<string, unknown>
}) {
  const str = typeof value === 'string' ? value : value == null ? '' : String(value)
  const label = spec.label
  switch (spec.kind) {
    case 'text':
      return <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} hint={<TemplateHint nodeIds={nodeIds} disabled={disabled} onInsert={p => onChange(`${str}${p}`)} />} />
    case 'textarea':
      return <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} multiline hint={<TemplateHint nodeIds={nodeIds} disabled={disabled} onInsert={p => onChange(`${str}${p}`)} />} />
    case 'number':
    case 'minutes':
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled}>
          <div className="flex items-center gap-2">
            <input aria-label={label} type="number" min={0} className={inputCls} disabled={disabled} value={str} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
            {spec.kind === 'minutes' && <span className="text-xs text-foreground-muted">min</span>}
          </div>
        </ExpressionInput>
      )
    case 'boolean':
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled}>
          <Toggle checked={!!value} onChange={onChange} disabled={disabled} label={label} />
        </ExpressionInput>
      )
    case 'select':
    case 'event':
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled}>
          <AdminSelect ariaLabel={label} className="w-full" disabled={disabled} value={str} onChange={onChange} placeholder="Choose…" options={[{ value: '', label: 'Choose…' }, ...(spec.options ?? []).map(o => ({ value: o.value, label: o.label }))]} />
        </ExpressionInput>
      )
    case 'multiselect':
      return <MultiSelectField label={label} value={value} onChange={onChange} options={spec.options ?? []} disabled={disabled} />
    case 'conditions':
      return <ConditionsField label={label} value={value} onChange={onChange} disabled={disabled} />
    case 'labels':
      return <LabelsField label={label} value={Array.isArray(value) ? (value as unknown[]).filter((x): x is string => typeof x === 'string') : []} onChange={onChange} disabled={disabled} />
    case 'args':
      return <ArgsField label={label} value={value} onChange={onChange} disabled={disabled} />
    case 'agents':
      return <AgentsField label={label} value={value} onChange={onChange} options={options} audience={audience} disabled={disabled} />
    case 'connection':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} clearable options={(options.connections ?? []).map(c => ({ value: c.id, label: c.name, hint: c.kind }))} placeholder="Search connections…" />
    case 'workflows':
      // An agent's tools: only workflows that can be called (they declare inputs on a "Called by another workflow" trigger).
      return <MultiSelectField label={label} value={value} onChange={onChange} disabled={disabled} options={(options.workflows ?? []).filter(w => w.inputs).map(w => ({ value: w.id, label: w.name }))} />
    case 'workflow':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={(options.workflows ?? []).map(w => ({ value: w.id, label: w.name, hint: w.status === 'active' ? undefined : w.status }))} placeholder="Search workflows…" />
    case 'inputs':
      return <InputsField label={label} value={value} onChange={onChange} disabled={disabled} />
    case 'workflow_inputs':
      return <WorkflowInputsField label={label} value={value} onChange={onChange} options={options} workflowId={typeof config?.workflowId === 'string' ? config.workflowId : ''} disabled={disabled} />
    case 'mapping':
      return <ArgsField label={label} value={value} onChange={onChange} disabled={disabled} valueHint="{{template}} or $.json.path" />
    case 'datetime':
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled}>
          <DateTimeField label={label} value={str} onChange={onChange} disabled={disabled} />
        </ExpressionInput>
      )
    case 'skill': {
      const pool = options.agents.filter(a => !audience || a.audience === audience || a.id === str)
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} clearable={!spec.required} options={pool.map(a => ({ value: a.id, label: a.title, hint: a.status === 'active' ? undefined : a.status }))} placeholder="Search agents…" />
    }
    case 'list':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.lists.map(l => ({ value: l.id, label: l.name }))} placeholder="Search lists…" />
    case 'template':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.whatsappTemplates.map(t => ({ value: t.slug, label: t.name, hint: t.slug }))} placeholder="Search approved templates…" />
    case 'sms_template':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.smsTemplates.map(t => ({ value: t.slug, label: t.name, hint: t.slug }))} placeholder="Search SMS templates…" />
    case 'tool':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.tools.map(t => ({ value: t.name, label: t.name, hint: t.effect }))} placeholder="Search tools…" />
    default:
      return <input aria-label={label} className={inputCls} disabled={disabled} value={str} onChange={e => onChange(e.target.value)} />
  }
}

/**
 * A store event trigger offers the events of the workflow's audience: store events for a shopper, platform events for a
 * store owner (with the days that event uses). Other nodes show their fields as the manifest has them.
 */
export function fieldsFor(node: WorkflowNode, fields: readonly FieldSpec[], audience?: string): readonly FieldSpec[] {
  if (node.type !== 'trigger.event') return fields
  const owner = audience === 'owner'
  const picked = OWNER_TRIGGER_EVENTS.find(e => e.value === node.config?.event)
  return fields.flatMap((f): FieldSpec[] => {
    if (f.key === 'event') return [{ ...f, options: owner ? OWNER_TRIGGER_EVENTS.map(({ value, label }) => ({ value, label })) : STORE_TRIGGER_EVENTS }]
    if (f.key === 'days') return owner && picked?.days ? [{ ...f, help: `${picked.daysHelp}. Default ${picked.days}.` }] : []
    return [f]
  })
}

/** What the Inspector changes on a node; null or false removes a settings, disabled or pinned key. */
export interface NodePatch {
  label?: string
  config?: Record<string, unknown>
  settings?: NodeSettings | null
  disabled?: boolean | null
  pinned?: null
}

const DEFAULT_RETRY: NodeRetry = { maxAttempts: 3, delaySeconds: 60, backoff: 'fixed' }
const clamp = (v: string, min: number, max: number, dflt: number) => (v.trim() === '' || Number.isNaN(Number(v)) ? dflt : Math.min(max, Math.max(min, Math.round(Number(v)))))

function NodeSettingsSection({ node, disabled, onChange }: { node: WorkflowNode; disabled?: boolean; onChange: (patch: NodePatch) => void }) {
  const [open, setOpen] = useState(!!(node.settings || node.disabled || node.pinned))
  const [showPin, setShowPin] = useState(false)
  const retry = node.settings?.retry
  const setSettings = (next: NodeSettings) => onChange({ settings: Object.keys(next).length ? next : null })
  const setRetry = (r: NodeRetry | undefined) => {
    const { retry: _drop, ...rest } = node.settings ?? {}
    setSettings(r ? { ...rest, retry: r } : rest)
  }
  const setTimeoutS = (v: string) => {
    const { timeoutSeconds: _drop, ...rest } = node.settings ?? {}
    setSettings(v.trim() === '' ? rest : { ...rest, timeoutSeconds: clamp(v, 1, 600, 1) })
  }
  return (
    <div className="space-y-3 border-t border-border-default pt-3" data-testid="node-settings">
      <button type="button" className="flex items-center gap-1 text-xs font-semibold text-foreground" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />} Settings
      </button>
      {open && (
        <div className="space-y-4 text-xs text-foreground-muted">
          <div className="space-y-2">
            <Toggle label="Retry on error" checked={!!retry} disabled={disabled} onChange={on => setRetry(on ? DEFAULT_RETRY : undefined)} />
            <p className="text-[11px]">Runs the node again when it takes its error exit. Never repeats a message whose delivery is unknown.</p>
            {retry && (
              <div className="space-y-2">
                <label className="block space-y-1">
                  Tries in all
                  <NumberInput aria-label="Tries in all" min={2} max={10} disabled={disabled} value={retry.maxAttempts} onChange={e => setRetry({ ...retry, maxAttempts: clamp(e.target.value, 2, 10, 3) })} />
                </label>
                <label className="block space-y-1">
                  Wait between (seconds)
                  <NumberInput aria-label="Wait between (seconds)" min={1} max={86400} disabled={disabled} value={retry.delaySeconds} onChange={e => setRetry({ ...retry, delaySeconds: clamp(e.target.value, 1, 86400, 60) })} />
                </label>
                <label className="block space-y-1">
                  Backoff
                  <AdminSelect ariaLabel="Backoff" disabled={disabled} value={retry.backoff} onChange={v => setRetry({ ...retry, backoff: v === 'exponential' ? 'exponential' : 'fixed' })} options={[{ value: 'fixed', label: 'Fixed' }, { value: 'exponential', label: 'Doubles each time' }]} />
                </label>
              </div>
            )}
          </div>
          <label className="block space-y-1">
            Time limit (seconds)
            <NumberInput aria-label="Time limit (seconds)" min={1} max={600} disabled={disabled} placeholder="None" value={node.settings?.timeoutSeconds ?? ''} onChange={e => setTimeoutS(e.target.value)} />
            <span className="block text-[11px]">The node takes its error exit (or fails the run) when it runs longer.</span>
          </label>
          <div className="space-y-1">
            <Toggle label="Turn this node off" checked={!!node.disabled} disabled={disabled} onChange={on => onChange({ disabled: on ? true : null })} />
            <p className="text-[11px]">Runs skip it and carry on by its first exit.</p>
          </div>
          {node.pinned && (
            <div className="space-y-1" data-testid="node-pinned">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">Pinned output · exit {node.pinned.port}</span>
                {!disabled && (
                  <button type="button" className={btnGhost} onClick={() => onChange({ pinned: null })}>
                    Unpin
                  </button>
                )}
              </div>
              <button type="button" className="underline" aria-expanded={showPin} onClick={() => setShowPin(v => !v)}>
                {showPin ? 'Hide output' : 'Show output'}
              </button>
              {showPin && <pre className="max-h-48 overflow-auto rounded bg-surface-secondary p-2 text-[11px] text-foreground">{JSON.stringify(node.pinned.output, null, 2)}</pre>}
              <p className="text-[11px]">Test runs use this output instead of running the node.</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** The right-hand form for the selected node: its label, a control per manifest field, and Delete. */
export default function Inspector({ node, nodeIds, options, audience, disabled, onChange, onDelete, workflowId, runId, onRunChange, ndvActions, nodeTypes }: {
  workflowId?: string
  /** The run the data panel and the live previews read; null is the latest test run. Kept in the Inspector when onRunChange is absent. */
  runId?: string | null
  onRunChange?: (runId: string | null) => void
  /** Beside the data panel's title (the "Test step" button). */
  ndvActions?: (node: WorkflowNode, runId: string | null) => ReactNode
  /** Node id to node type, so a node that has not run still offers its manifest's output fields. */
  nodeTypes?: Record<string, string>
  node: WorkflowNode
  nodeIds: string[]
  options: Options
  audience?: string
  disabled?: boolean
  onChange: (patch: NodePatch) => void
  onDelete: () => void
}) {
  const spec = nodeSpec(node.type)
  const [ownRun, setOwnRun] = useState<string | null>(null)
  const pickedRun = onRunChange ? (runId ?? null) : ownRun
  const pickRun = onRunChange ?? setOwnRun
  const { sample, loading, error } = useSample(workflowId, pickedRun)
  const target = useRef<NdvTarget | null>(null)
  const ndv = useMemo<NdvCtx>(() => {
    const nodeKeys: Record<string, string[]> = {}
    for (const id of nodeIds) {
      const out = sample?.context?.nodes?.[id]
      const t = nodeTypes?.[id] ?? sample?.steps.find(s => s.node_id === id)?.node_type
      if (out && typeof out === 'object' && !Array.isArray(out)) nodeKeys[id] = Object.keys(out)
      else nodeKeys[id] = (t ? nodeSpec(t)?.outputs : undefined)?.map(o => o.key) ?? []
    }
    return { scope: scopeOfSample(sample), target, nodeKeys }
  }, [sample, nodeIds, nodeTypes])
  if (!spec) return <p className="text-sm text-red-600 dark:text-red-400">Unknown node type {node.type}. Delete it.</p>
  const setField = (key: string, v: unknown) => onChange({ config: { ...node.config, [key]: v } })
  const pick = (root: string, segments: (string | number)[]) => {
    const t = target.current
    if (t) t.insert(tokenFor(root, segments, t.expression))
  }
  return (
    <NdvContext.Provider value={ndv}>
    <div className="space-y-4" data-testid="inspector">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{spec.label}</p>
          <p className="mt-0.5 text-xs text-foreground-muted">{CATEGORY_LABEL[spec.category]} · <span className="font-mono">{node.id}</span></p>
        </div>
        {!disabled && <IconButton icon={Trash2} label="Delete node" variant="danger" onClick={onDelete} />}
      </div>
      <p className="text-xs text-foreground-muted">{spec.description}</p>
      {spec.outputs && (
        <details className="text-xs text-foreground-muted">
          <summary className="cursor-pointer select-none">What later steps can use</summary>
          <dl className="mt-1.5 space-y-1">
            {spec.outputs.map(o => (
              <div key={o.key}>
                <dt className="break-all font-mono text-foreground">{`{{nodes.${node.id}.${o.key}}}`}</dt>
                <dd>{o.help}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      <NodeDataPanel nodeId={node.id} spec={spec} nodeIds={nodeIds} nodeTypes={nodeTypes} workflowId={workflowId} sample={sample} loading={loading} error={error} runId={pickedRun} onRunChange={pickRun} actions={ndvActions?.(node, pickedRun)} onPick={pick} />
      <label className="block space-y-1 text-xs text-foreground-muted">
        Name on the canvas
        <input aria-label="Node name" className={inputCls} disabled={disabled} placeholder={spec.label} value={node.label ?? ''} onChange={e => onChange({ label: e.target.value })} />
      </label>
      {fieldsFor(node, spec.fields, audience).map(f => (
        <div key={f.key} className="space-y-1 text-xs text-foreground-muted">
          <div className="flex flex-wrap items-center gap-1.5">
            <span>{f.label}</span>
            {f.required && <Badge tone="blue">Required</Badge>}
          </div>
          <FieldInput spec={f} value={node.config?.[f.key]} onChange={v => setField(f.key, v)} options={options} audience={audience} nodeIds={nodeIds.filter(id => id !== node.id)} disabled={disabled} config={node.config} />
          {f.help && <p className="text-[11px]">{f.help}</p>}
        </div>
      ))}
      {isTrigger(node) && <TriggerListen workflowId={workflowId} nodeType={node.type} disabled={disabled} />}
      {!isTrigger(node) && <NodeSettingsSection node={node} disabled={disabled} onChange={onChange} />}
    </div>
    </NdvContext.Provider>
  )
}
