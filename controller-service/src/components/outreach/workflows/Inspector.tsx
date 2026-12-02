'use client'

import { useId, useMemo, useState } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { Badge, btnGhost, inputCls } from '@/components/admin/kit/core'
import IconButton from '@/components/ui/IconButton'
import Select from '@/components/ui/Select'
import Toggle from '@/components/ui/Toggle'
import { nodeSpec, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import type { WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { CATEGORY_LABEL, TEMPLATE_PATHS } from './graph-utils'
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

function ArgsField({ value, onChange, disabled, label }: { value: unknown; onChange: (v: Record<string, string>) => void; disabled?: boolean; label: string }) {
  const [rows, setRows] = useState<Pair[]>(() => toPairs(value))
  const push = (next: Pair[]) => {
    setRows(next)
    onChange(Object.fromEntries(next.filter(r => r.k.trim()).map(r => [r.k.trim(), r.v])))
  }
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          <input aria-label={`${label} name ${i + 1}`} className={`${inputCls} w-2/5`} placeholder="name" disabled={disabled} value={r.k} onChange={e => push(rows.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} />
          <input aria-label={`${label} value ${i + 1}`} className={inputCls} placeholder="value or {{template}}" disabled={disabled} value={r.v} onChange={e => push(rows.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)))} />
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
export function FieldInput({ spec, value, onChange, options, audience, nodeIds = [], disabled }: {
  spec: FieldSpec
  value: unknown
  onChange: (v: unknown) => void
  options: Options
  audience?: string
  nodeIds?: string[]
  disabled?: boolean
}) {
  const str = typeof value === 'string' ? value : value == null ? '' : String(value)
  const label = spec.label
  switch (spec.kind) {
    case 'text':
      return (
        <>
          <input aria-label={label} className={inputCls} disabled={disabled} value={str} onChange={e => onChange(e.target.value)} />
          <TemplateHint nodeIds={nodeIds} disabled={disabled} onInsert={p => onChange(`${str}${p}`)} />
        </>
      )
    case 'textarea':
      return (
        <>
          <textarea aria-label={label} rows={4} className={inputCls} disabled={disabled} value={str} onChange={e => onChange(e.target.value)} />
          <TemplateHint nodeIds={nodeIds} disabled={disabled} onInsert={p => onChange(`${str}${p}`)} />
        </>
      )
    case 'number':
    case 'minutes':
      return (
        <div className="flex items-center gap-2">
          <input aria-label={label} type="number" min={0} className={inputCls} disabled={disabled} value={str} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
          {spec.kind === 'minutes' && <span className="text-xs text-foreground-muted">min</span>}
        </div>
      )
    case 'boolean':
      return <Toggle checked={!!value} onChange={onChange} disabled={disabled} label={label} />
    case 'select':
    case 'event':
      return (
        <Select aria-label={label} className="w-full" disabled={disabled} value={str} onChange={onChange} placeholder="Choose…" options={[{ value: '', label: 'Choose…' }, ...(spec.options ?? []).map(o => ({ value: o.value, label: o.label }))]} />
      )
    case 'labels':
      return <LabelsField label={label} value={Array.isArray(value) ? (value as unknown[]).filter((x): x is string => typeof x === 'string') : []} onChange={onChange} disabled={disabled} />
    case 'args':
      return <ArgsField label={label} value={value} onChange={onChange} disabled={disabled} />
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

/** The right-hand form for the selected node: its label, a control per manifest field, and Delete. */
export default function Inspector({ node, nodeIds, options, audience, disabled, onChange, onDelete }: {
  node: WorkflowNode
  nodeIds: string[]
  options: Options
  audience?: string
  disabled?: boolean
  onChange: (patch: { label?: string; config?: Record<string, unknown> }) => void
  onDelete: () => void
}) {
  const spec = nodeSpec(node.type)
  if (!spec) return <p className="text-sm text-red-600 dark:text-red-400">Unknown node type {node.type}. Delete it.</p>
  const setField = (key: string, v: unknown) => onChange({ config: { ...node.config, [key]: v } })
  return (
    <div className="space-y-4" data-testid="inspector">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{spec.label}</p>
          <p className="mt-0.5 text-xs text-foreground-muted">{CATEGORY_LABEL[spec.category]} · <span className="font-mono">{node.id}</span></p>
        </div>
        {!disabled && <IconButton icon={Trash2} label="Delete node" variant="danger" onClick={onDelete} />}
      </div>
      <p className="text-xs text-foreground-muted">{spec.description}</p>
      <label className="block space-y-1 text-xs text-foreground-muted">
        Name on the canvas
        <input aria-label="Node name" className={inputCls} disabled={disabled} placeholder={spec.label} value={node.label ?? ''} onChange={e => onChange({ label: e.target.value })} />
      </label>
      {spec.fields.map(f => (
        <div key={f.key} className="space-y-1 text-xs text-foreground-muted">
          <div className="flex flex-wrap items-center gap-1.5">
            <span>{f.label}</span>
            {f.required && <Badge tone="blue">Required</Badge>}
          </div>
          <FieldInput spec={f} value={node.config?.[f.key]} onChange={v => setField(f.key, v)} options={options} audience={audience} nodeIds={nodeIds.filter(id => id !== node.id)} disabled={disabled} />
          {f.help && <p className="text-[11px]">{f.help}</p>}
        </div>
      ))}
    </div>
  )
}
