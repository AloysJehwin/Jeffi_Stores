'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Sparkles, X } from 'lucide-react'
import { btnGhost } from '@/components/admin/kit/core'
import { TextInput } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import { INPUT_FIELD_TYPES, INPUT_NAME, subjectInput, suggestInputs, workflowInputs, type InputFieldType, type WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'
import { textKey } from '../node-text'

export const INPUT_TYPE_LABEL: Record<InputFieldType, string> = {
  text: 'Text', long_text: 'Long text', number: 'Number', phone: 'Phone', email: 'Email', url: 'URL', select: 'Choice', boolean: 'Yes/no', date: 'Date', json: 'JSON',
}

// i18n-keys: controller.workflows.params.inputTypes.*
const NONE = '__none'
const EMPTY_GRAPH: WorkflowGraph = { nodes: [], edges: [] }
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** The saved value as rows, kept as typed (an invalid name stays visible so it can be fixed). */
function readRows(value: unknown): WorkflowInput[] {
  return (Array.isArray(value) ? value : []).filter(isRecord).map(x => ({
    name: String(x.name ?? ''),
    ...(typeof x.label === 'string' && x.label ? { label: x.label } : {}),
    type: (INPUT_FIELD_TYPES as readonly string[]).includes(String(x.type)) ? (x.type as InputFieldType) : 'text',
    ...(x.required === true ? { required: true } : {}),
    ...(typeof x.description === 'string' && x.description ? { description: x.description } : {}),
    ...(typeof x.example === 'string' && x.example ? { example: x.example } : {}),
    ...(Array.isArray(x.options) ? { options: x.options.map(String) } : {}),
    ...(x.default !== undefined && x.default !== '' && x.default !== null ? { default: x.default as WorkflowInput['default'] } : {}),
    ...(typeof x.group === 'string' && x.group ? { group: x.group } : {}),
    ...(x.highlight === true ? { highlight: true } : {}),
  }))
}

const parseOptions = (t: string) => t.split(',').map(s => s.trim()).filter(Boolean)

/** Comma-separated options with their own text, so a trailing comma survives typing. */
function OptionsText({ options, onChange, disabled, label }: { options: string[]; onChange: (v: string[]) => void; disabled?: boolean; label: string }) {
  const [text, setText] = useState(options.join(', '))
  useEffect(() => {
    if (parseOptions(text).join('\u0000') !== options.join('\u0000')) setText(options.join(', '))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options])
  // i18n-ignore: sample values
  return <TextInput aria-label={label} placeholder="yes, no, maybe" disabled={disabled} value={text} onChange={e => { setText(e.target.value); onChange(parseOptions(e.target.value)) }} />
}

const defaultOf = (type: InputFieldType, raw: string): WorkflowInput['default'] | undefined => {
  if (raw === '') return undefined
  if (type === 'number' && !Number.isNaN(Number(raw))) return Number(raw)
  if (type === 'boolean') return /^(true|yes|1)$/i.test(raw)
  return raw
}

/** What the person typed for an input's name, and the problem with it (a message key). */
function nameProblem(name: string, rows: WorkflowInput[], i: number) {
  if (!INPUT_NAME.test(name)) return 'params.inputs.badName' as const
  if (rows.some((r, j) => j !== i && r.name === name)) return 'params.inputs.nameUsed' as const
  return null
}

/** The trigger's own fixed schema (a store or platform event): read only. */
export function EventInputsNote({ graph }: { graph: WorkflowGraph }) {
  const t = useTranslations('controller.workflows')
  const fields = workflowInputs(graph)
  return (
    <p className="text-[11px] text-foreground-muted" data-testid="event-fields">
      {t('params.inputs.eventFields', { fields: fields.length ? fields.map(f => f.name).join(', ') : 'phone, …' })}
    </p>
  )
}

/**
 * The trigger's "Workflow inputs": one card per input (name, label, type, required, more options), then "Run is about
 * (phone)", Add input and Add inputs this workflow uses. Writes config.inputs and config.subject.
 */
export default function InputsSchemaField({ value, config, graph = EMPTY_GRAPH, onPatch, disabled, label }: {
  value: unknown
  config?: Record<string, unknown>
  graph?: WorkflowGraph
  /** Changes the trigger's config: `inputs` and/or `subject`. */
  onPatch: (patch: { inputs?: WorkflowInput[]; subject?: string }) => void
  disabled?: boolean
  label: string
}) {
  const t = useTranslations('controller.workflows')
  const typeLabel = (type: InputFieldType) => {
    const key = `params.inputTypes.${textKey(type)}`
    return t.has(key) ? t(key) : INPUT_TYPE_LABEL[type]
  }
  const rows = readRows(value)
  const [open, setOpen] = useState<Set<number>>(new Set())
  const push = (next: WorkflowInput[]) => onPatch({ inputs: next })
  const patch = (i: number, p: Partial<WorkflowInput>) =>
    push(rows.map((x, j) => {
      if (j !== i) return x
      const m = { ...x, ...p }
      for (const k of ['label', 'description', 'example', 'default', 'group'] as const) if (m[k] === '' || m[k] === undefined) delete m[k]
      if (!m.required) delete m.required
      if (!m.highlight) delete m.highlight
      if (m.type !== 'select' || !m.options?.length) delete m.options
      return m
    }))
  const move = (i: number, d: number) => {
    const j = i + d
    if (j < 0 || j >= rows.length) return
    const next = [...rows]
    ;[next[i], next[j]] = [next[j], next[i]]
    push(next)
  }
  const toggleOpen = (i: number) => setOpen(s => {
    const n = new Set(s)
    if (n.has(i)) n.delete(i)
    else n.add(i)
    return n
  })
  const addBlank = () => {
    let n = rows.length + 1
    while (rows.some(r => r.name === `input_${n}`)) n++
    push([...rows, { name: `input_${n}`, type: 'text' }])
  }
  const suggested = suggestInputs(graph)
  const missing = suggested.filter(s => !rows.some(r => r.name === s.name))
  const phones = rows.filter(r => r.type === 'phone' && INPUT_NAME.test(r.name))
  const configured = typeof config?.subject === 'string' ? config.subject : undefined
  const subject = configured !== undefined && (configured === '' || phones.some(p => p.name === configured)) ? configured : subjectInput(graph) ?? ''

  return (
    <div className="space-y-3" data-testid="inputs-schema">
      {rows.length === 0 && suggested.length > 0 && (
        <div role="status" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          <p>{t('params.inputs.noneDeclared')}</p>
          <p className="font-mono text-[11px]">{suggested.map(s => s.name).join(', ')}</p>
          {!disabled && (
            <button type="button" className={btnGhost} onClick={() => push(suggested)}>
              {t('params.inputs.useThese')}
            </button>
          )}
        </div>
      )}
      {rows.map((r, i) => {
        const problem = nameProblem(r.name, rows, i)
        const more = open.has(i)
        return (
          <div key={i} className="space-y-2 rounded-lg border border-border-default p-2" data-testid="input-row">
            <div className="grid grid-cols-2 gap-2">
              <div className="min-w-0 space-y-1">
                <TextInput aria-label={t('params.rowName', { label, number: i + 1 })} aria-invalid={!!problem} placeholder={t('params.namePlaceholder')} disabled={disabled} value={r.name} onChange={e => patch(i, { name: e.target.value })} />
                {problem && <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">{t(problem)}</p>}
              </div>
              <TextInput aria-label={t('params.inputs.labelAria', { label, number: i + 1 })} placeholder={t('params.inputs.labelPlaceholder')} disabled={disabled} value={r.label ?? ''} onChange={e => patch(i, { label: e.target.value })} />
              <AdminSelect ariaLabel={t('params.inputs.typeAria', { label, number: i + 1 })} className="w-full" disabled={disabled} value={r.type} onChange={v => patch(i, { type: v as InputFieldType })} options={INPUT_FIELD_TYPES.map(type => ({ value: type, label: typeLabel(type) }))} />
              <div className="flex min-h-8 min-w-0 items-center">
                <Toggle label={t('params.required')} checked={!!r.required} disabled={disabled} onChange={v => patch(i, { required: v })} />
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" className={btnGhost} aria-expanded={more} aria-label={t('params.inputs.moreAria', { label, number: i + 1 })} onClick={() => toggleOpen(i)}>
                {more ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />} {t('params.inputs.more')}
              </button>
              <span className="ms-auto flex items-center gap-1">
                {!disabled && <IconButton icon={ArrowUp} label={t('params.inputs.moveUp', { number: i + 1 })} disabled={i === 0} onClick={() => move(i, -1)} />}
                {!disabled && <IconButton icon={ArrowDown} label={t('params.inputs.moveDown', { number: i + 1 })} disabled={i === rows.length - 1} onClick={() => move(i, 1)} />}
                {!disabled && <IconButton icon={X} label={t('params.inputs.removeInput', { number: i + 1 })} variant="danger" onClick={() => push(rows.filter((_, j) => j !== i))} />}
              </span>
            </div>
            {more && (
              <div className="grid grid-cols-1 gap-2">
                <TextInput aria-label={t('params.inputs.descriptionAria', { label, number: i + 1 })} placeholder={t('params.inputs.descriptionPlaceholder')} maxLength={200} disabled={disabled} value={r.description ?? ''} onChange={e => patch(i, { description: e.target.value })} />
                <TextInput aria-label={t('params.inputs.exampleAria', { label, number: i + 1 })} placeholder={t('params.inputs.examplePlaceholder')} disabled={disabled} value={r.example ?? ''} onChange={e => patch(i, { example: e.target.value })} />
                {r.type === 'select' && <OptionsText label={t('params.inputs.optionsAria', { label, number: i + 1 })} options={r.options ?? []} disabled={disabled} onChange={v => patch(i, { options: v })} />}
                <TextInput aria-label={t('params.inputs.defaultAria', { label, number: i + 1 })} placeholder={t('params.inputs.defaultPlaceholder')} disabled={disabled} value={r.default === undefined ? '' : String(r.default)} onChange={e => patch(i, { default: defaultOf(r.type, e.target.value) })} />
                <TextInput aria-label={t('params.inputs.grouping.aria', { label, number: i + 1 })} placeholder={t('params.inputs.grouping.placeholder')} maxLength={60} disabled={disabled} value={r.group ?? ''} onChange={e => patch(i, { group: e.target.value })} />
                <div className="flex min-h-8 min-w-0 items-center">
                  <Toggle label={t('params.inputs.grouping.highlight')} checked={!!r.highlight} disabled={disabled} onChange={v => patch(i, { highlight: v })} />
                </div>
              </div>
            )}
          </div>
        )
      })}
      <div className="space-y-1 text-xs text-foreground-muted">
        <span>{t('params.inputs.subject')}</span>
        <AdminSelect
          ariaLabel={t('params.inputs.subject')}
          className="w-full"
          disabled={disabled}
          value={subject === '' ? NONE : subject}
          onChange={v => onPatch({ subject: v === NONE ? '' : v })}
          options={[...phones.map(p => ({ value: p.name, label: p.label || p.name })), { value: NONE, label: t('params.inputs.nobody') }]}
        />
      </div>
      {!disabled && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnGhost} onClick={addBlank}>
            <Plus size={14} /> {t('params.inputs.addInput')}
          </button>
          {missing.length > 0 && (
            <button type="button" className={btnGhost} onClick={() => push([...rows, ...missing])}>
              <Sparkles size={14} /> {t('params.inputs.addUsed')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
