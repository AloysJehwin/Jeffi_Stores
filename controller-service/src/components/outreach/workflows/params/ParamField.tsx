'use client'

import AdminSelect from '@/components/admin/AdminSelect'
import { NumberInput, TextInput } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import type { FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { workflowInputs, type WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'
import ConditionsField from '../fields/ConditionsField'
import { inputPaths } from '../graph-utils'
import ExpressionInput from '../ndv/ExpressionInput'
import type { Options } from '../types'
import AgentsField from './AgentsField'
import ArgsField from './ArgsField'
import DateTimeField from './DateTimeField'
import InputsSchemaField from './InputsSchemaField'
import LabelsField from './LabelsField'
import MultiSelectField from './MultiSelectField'
import SearchPicker from './SearchPicker'
import WorkflowInputsField from './WorkflowInputsField'

const NO_PATHS: { label: string; path: string }[] = []

/** One manifest field as the control its kind calls for. Most kinds are fixed or an expression, with the input picker. */
export default function ParamField({ spec, value, onChange, options, disabled, config, graph, nodeId, paths, inputs, onPatchConfig }: {
  spec: FieldSpec
  value: unknown
  onChange: (v: unknown) => void
  options: Options
  disabled?: boolean
  /** The node's whole config, for a field that depends on another (workflow_inputs reads workflowId). */
  config?: Record<string, unknown>
  /** The draft graph and this node: the input picker lists the inputs and earlier nodes. */
  graph?: WorkflowGraph
  nodeId?: string
  /** Given, instead of being built from graph and nodeId. */
  paths?: { label: string; path: string }[]
  /** The declared inputs, for "Fill from inputs". */
  inputs?: WorkflowInput[]
  /** Changes several config keys at once (the trigger's inputs and subject). */
  onPatchConfig?: (patch: Record<string, unknown>) => void
}) {
  const str = typeof value === 'string' ? value : value == null ? '' : String(value)
  const label = spec.label
  const pathList = paths ?? (graph ? inputPaths(graph, nodeId) : NO_PATHS)
  const declared = inputs ?? (graph ? workflowInputs(graph) : [])
  switch (spec.kind) {
    case 'text':
      return <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList} />
    case 'phone':
      return <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} placeholder="{{input.phone}}" paths={pathList} />
    case 'textarea':
      return <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} multiline paths={pathList} />
    case 'number':
    case 'minutes':
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList}>
          <div className="flex items-center gap-2">
            <NumberInput aria-label={label} min={0} disabled={disabled} value={str} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
            {spec.kind === 'minutes' && <span className="text-xs text-foreground-muted">min</span>}
          </div>
        </ExpressionInput>
      )
    case 'boolean':
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList}>
          <div className="flex h-control items-center">
            <Toggle checked={!!value} onChange={onChange} disabled={disabled} label={label} />
          </div>
        </ExpressionInput>
      )
    case 'select':
    case 'event':
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList}>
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
      return <ArgsField label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList} fillFromInputs={!!spec.fillFromInputs} inputs={declared} help={spec.help} />
    case 'mapping':
      return <ArgsField label={label} value={value} onChange={onChange} disabled={disabled} valueHint="{{template}} or $.json.path" paths={pathList} />
    case 'agents':
      return <AgentsField label={label} value={value} onChange={onChange} options={options} disabled={disabled} />
    case 'connection':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} clearable options={(options.connections ?? []).map(c => ({ value: c.id, label: c.name, hint: c.kind }))} placeholder="Search connections…" />
    case 'workflows':
      // An agent's tools: only workflows that can be called (they declare inputs on a "Called by another workflow" trigger).
      return <MultiSelectField label={label} value={value} onChange={onChange} disabled={disabled} options={(options.workflows ?? []).filter(w => w.inputs).map(w => ({ value: w.id, label: w.name }))} />
    case 'workflow':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={(options.workflows ?? []).map(w => ({ value: w.id, label: w.name, hint: w.status === 'active' ? undefined : w.status }))} placeholder="Search workflows…" />
    case 'inputs':
      return <InputsSchemaField label={label} value={value} config={config} graph={graph} disabled={disabled} onPatch={p => (onPatchConfig ? onPatchConfig(p) : p.inputs && onChange(p.inputs))} />
    case 'workflow_inputs':
      return <WorkflowInputsField label={label} value={value} onChange={onChange} options={options} workflowId={typeof config?.workflowId === 'string' ? config.workflowId : ''} disabled={disabled} paths={pathList} />
    case 'datetime':
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList}>
          <DateTimeField label={label} value={str} onChange={onChange} disabled={disabled} />
        </ExpressionInput>
      )
    case 'skill':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} clearable={!spec.required} options={options.agents.map(a => ({ value: a.id, label: a.title, hint: a.status === 'active' ? undefined : a.status }))} placeholder="Search agents…" />
    case 'list':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.lists.map(l => ({ value: l.id, label: l.name }))} placeholder="Search lists…" />
    case 'template':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.whatsappTemplates.map(t => ({ value: t.slug, label: t.name, hint: t.approved === false ? `${t.slug} · not approved yet` : t.slug }))} placeholder="Search WhatsApp templates…" />
    case 'sms_template':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.smsTemplates.map(t => ({ value: t.slug, label: t.name, hint: t.slug }))} placeholder="Search SMS templates…" />
    case 'tool':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.tools.map(t => ({ value: t.name, label: t.name, hint: t.effect }))} placeholder="Search tools…" />
    default:
      return <TextInput aria-label={label} disabled={disabled} value={str} onChange={e => onChange(e.target.value)} />
  }
}

export { ParamField }
