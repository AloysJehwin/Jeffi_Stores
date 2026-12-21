'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { NumberInput, TextInput } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import type { FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { workflowInputs, type WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'
import ConditionsField from '../fields/ConditionsField'
import { inputPaths } from '../graph-utils'
import { useItemsCtx } from '../items/context'
import { enumText } from '../ndv/enum-text'
import ExpressionInput from '../ndv/ExpressionInput'
import type { FieldAi } from '../ndv/field-ai'
import type { Options } from '../types'
import AgentsField from './AgentsField'
import ArgsField from './ArgsField'
import AssignmentsField from './AssignmentsField'
import CodeField from './CodeField'
import CollectionField, { type RenderChild } from './CollectionField'
import ColorField from './ColorField'
import DateTimeField from './DateTimeField'
import FilterField from './FilterField'
import FixedCollectionField from './FixedCollectionField'
import InputsSchemaField from './InputsSchemaField'
import JsonField from './JsonField'
import LabelsField from './LabelsField'
import LoadedSelect from './LoadedSelect'
import { canBeModelFilled, fromAITypeOf, modelKey } from './model-field'
import MultiSelectField from './MultiSelectField'
import NoticeField from './NoticeField'
import OutputFieldsField from './OutputFieldsField'
import ParamsField from './ParamsField'
import SearchPicker from './SearchPicker'
import WorkflowInputsField from './WorkflowInputsField'

const NO_PATHS: { label: string; path: string }[] = []

/**
 * One manifest field as the control its kind calls for. Most kinds are fixed or an expression, with the input picker.
 * The spec's label, help and option names are shown as given: the Inspector passes them in the viewer's language.
 */
export default function ParamField({ spec, value, onChange, options, disabled, config, graph, nodeId, paths, inputs, onPatchConfig, fromAI, keyPath = [] }: {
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
  /** The node hangs under an agent as a tool: its text-like fields can be left to the model. */
  fromAI?: boolean
  /** The keys above this field, when it sits in a collection: they make its parameter name for the model. */
  keyPath?: string[]
}) {
  const t = useTranslations('controller.workflows')
  // Inside an items workflow (ItemsProvider above) text-like fields take '=' expressions with a live result; the legacy {{path}} mode stays elsewhere.
  const itemsMode = !!useItemsCtx()
  const str = typeof value === 'string' ? value : value == null ? '' : String(value)
  const label = spec.label
  const statusHint = (status: string) => (status === 'active' ? undefined : enumText(t, 'params.status', status))
  const pathList = paths ?? (graph ? inputPaths(graph, nodeId) : NO_PATHS)
  const declared = inputs ?? (graph ? workflowInputs(graph) : [])
  const model = fromAI && canBeModelFilled(spec) ? { key: modelKey(...keyPath, spec.key), type: fromAITypeOf(spec) } : undefined
  const renderChild: RenderChild = (child, v, set, scope) => (
    <ParamField spec={child} value={v} onChange={set} options={options} disabled={disabled} config={scope.config} graph={graph} nodeId={nodeId} paths={pathList} inputs={declared} fromAI={fromAI} keyPath={[...keyPath, spec.key, ...scope.path]} />
  )
  // The resource and the operation pick what the node does: always fixed.
  if (spec.key === 'resource' || spec.key === 'operation') {
    return <AdminSelect ariaLabel={label} className="w-full" disabled={disabled} value={str} onChange={onChange} placeholder={t('params.choose')} options={(spec.options ?? []).map(o => ({ value: o.value, label: o.label }))} />
  }
  switch (spec.kind) {
    case 'text':
      return <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList} model={model} placeholder={spec.placeholder} />
    case 'phone':
      return <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} placeholder={spec.placeholder ?? '{{input.phone}}'} paths={pathList} model={model} />
    case 'textarea': {
      // Prose fields (messages, instructions, notes) get the AI sparkle; JSON, HTML and raw bodies opt out in the manifest.
      const step = graph?.nodes.find(n => n.id === nodeId)
      const ai: FieldAi | undefined = spec.aiWrite === false ? undefined : {
        fieldLabel: label,
        context: [`A field of the workflow step "${step?.label || step?.type || 'step'}" in the platform's outreach and automation workflows.`, spec.help].filter(Boolean).join(' '),
      }
      return <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} multiline paths={pathList} model={model} placeholder={spec.placeholder} ai={ai} />
    }
    case 'number':
    case 'minutes':
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList} model={model}>
          <div className="flex items-center gap-2">
            <NumberInput aria-label={label} min={spec.min ?? (itemsMode ? undefined : 0)} max={spec.max} disabled={disabled} value={str} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
            {spec.kind === 'minutes' && <span className="text-xs text-foreground-muted">{t('params.minutesUnit')}</span>}
          </div>
        </ExpressionInput>
      )
    case 'boolean':
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList} model={model}>
          <div className="flex min-h-8 items-center">
            <Toggle checked={!!value} onChange={onChange} disabled={disabled} label={label} />
          </div>
        </ExpressionInput>
      )
    case 'select':
    case 'event':
      if (spec.loadOptions && spec.kind === 'select') return <LoadedSelect spec={spec} value={value} onChange={onChange} disabled={disabled} config={config} paths={pathList} model={model} />
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList} model={model}>
          <AdminSelect ariaLabel={label} className="w-full" disabled={disabled} value={str} onChange={onChange} placeholder={t('params.choose')} options={[{ value: '', label: t('params.choose') }, ...(spec.options ?? []).map(o => ({ value: o.value, label: o.label }))]} />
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
      return <ArgsField label={label} value={value} onChange={onChange} disabled={disabled} valueHint={t('params.templateOrPath', { template: '{{template}}', path: '$.json.path' })} paths={pathList} />
    case 'agents':
      return <AgentsField label={label} value={value} onChange={onChange} options={options} disabled={disabled} />
    case 'connection':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} clearable options={(options.connections ?? []).map(c => ({ value: c.id, label: c.name, hint: c.kind }))} placeholder={t('params.searchConnections')} />
    case 'workflows':
      // An agent's tools: only workflows that can be called (they declare inputs on a "Called by another workflow" trigger).
      return <MultiSelectField label={label} value={value} onChange={onChange} disabled={disabled} options={(options.workflows ?? []).filter(w => w.inputs).map(w => ({ value: w.id, label: w.name }))} />
    case 'workflow':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={(options.workflows ?? []).map(w => ({ value: w.id, label: w.name, hint: statusHint(w.status) }))} placeholder={t('params.searchWorkflows')} />
    case 'inputs':
      return <InputsSchemaField label={label} value={value} config={config} graph={graph} disabled={disabled} onPatch={p => (onPatchConfig ? onPatchConfig(p) : p.inputs && onChange(p.inputs))} />
    case 'workflow_inputs':
      return <WorkflowInputsField label={label} value={value} onChange={onChange} options={options} workflowId={typeof config?.workflowId === 'string' ? config.workflowId : ''} disabled={disabled} paths={pathList} />
    case 'datetime':
      return (
        <ExpressionInput label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList} model={model}>
          <DateTimeField label={label} value={str} onChange={onChange} disabled={disabled} />
        </ExpressionInput>
      )
    case 'json':
      return <JsonField label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList} model={model} placeholder={spec.placeholder} />
    case 'collection':
      return <CollectionField spec={spec} value={value} onChange={onChange} disabled={disabled} renderChild={renderChild} />
    case 'fixed_collection':
      return <FixedCollectionField spec={spec} value={value} onChange={onChange} disabled={disabled} renderChild={renderChild} />
    case 'assignments':
      return <AssignmentsField label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList} />
    case 'filter':
      return <FilterField label={label} value={value} onChange={onChange} disabled={disabled} paths={pathList} />
    case 'code':
      return <CodeField spec={spec} label={label} value={value} onChange={onChange} disabled={disabled} />
    case 'notice':
      return <NoticeField text={spec.help ?? label} />
    case 'color':
      return <ColorField label={label} value={value} onChange={onChange} disabled={disabled} />
    case 'params':
      return <ParamsField spec={spec} value={value} onChange={onChange} disabled={disabled} config={config} renderChild={renderChild} paths={pathList} />
    case 'output_fields':
      return <OutputFieldsField label={label} value={value} onChange={onChange} disabled={disabled} />
    case 'skill':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} clearable={!spec.required} options={options.agents.map(a => ({ value: a.id, label: a.title, hint: statusHint(a.status) }))} placeholder={t('params.searchAgents')} />
    case 'list':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.lists.map(l => ({ value: l.id, label: l.name }))} placeholder={t('params.searchLists')} />
    case 'template':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.whatsappTemplates.map(w => ({ value: w.slug, label: w.name, hint: w.approved === false ? t('params.notApproved', { slug: w.slug }) : w.slug }))} placeholder={t('params.searchWhatsappTemplates')} />
    case 'sms_template':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.smsTemplates.map(s => ({ value: s.slug, label: s.name, hint: s.slug }))} placeholder={t('params.searchSmsTemplates')} />
    case 'tool':
      return <SearchPicker label={label} value={str} onChange={onChange} disabled={disabled} options={options.tools.map(tool => ({ value: tool.name, label: tool.name, hint: tool.effect ? enumText(t, 'params.toolEffect', tool.effect) : undefined }))} placeholder={t('params.searchTools')} />
    default:
      return <TextInput aria-label={label} disabled={disabled} value={str} placeholder={spec.placeholder} onChange={e => onChange(e.target.value)} />
  }
}

export { ParamField }
