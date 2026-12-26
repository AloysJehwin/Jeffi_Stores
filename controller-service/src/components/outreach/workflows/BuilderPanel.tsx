'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Trash2, TriangleAlert, Ungroup, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/admin/kit/core'
import { TextArea, TextInput } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { MAX_EXPOSED, MAX_GROUP_DESCRIPTION, MAX_GROUP_LABEL, type GroupPatch } from '@controller/lib/outreach/workflows/builders'
import { workflowInputs } from '@controller/lib/outreach/workflows/inputs'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { GROUP_COLORS, type ExposedSetting, type NodeGroup, type WorkflowGraph, type WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { GROUP_STYLES } from './canvas/group-colors'
import { CATEGORY_ICON, inputPaths, parentOf, subNodeTitle } from './graph-utils'
import { localField, usePathWords, visibleFields } from './Inspector'
import { fallbackInput, NdvContext, scopeOfSample, type NdvCtx } from './ndv/data'
import { iconFor } from './node-icons'
import { useNodeText } from './node-text'
import ParamField from './params/ParamField'
import type { Options } from './types'

const SECTION_TITLE = 'text-[11px] font-semibold uppercase tracking-wide text-foreground-muted'
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500'

/** The builder's nodes, each followed by what hangs under it, with the depth to indent by. */
function memberTree(graph: WorkflowGraph, ids: string[]): { node: WorkflowNode; depth: number }[] {
  const kids = new Map<string, WorkflowNode[]>()
  const roots: WorkflowNode[] = []
  for (const node of ids.flatMap(id => graph.nodes.find(n => n.id === id) ?? [])) {
    const parent = parentOf(graph, node.id)
    if (parent && ids.includes(parent.id)) kids.set(parent.id, [...(kids.get(parent.id) ?? []), node])
    else roots.push(node)
  }
  const walk = (node: WorkflowNode, depth: number): { node: WorkflowNode; depth: number }[] => [{ node, depth }, ...(kids.get(node.id) ?? []).flatMap(k => walk(k, depth + 1))]
  return roots.flatMap(n => walk(n, 0))
}

// i18n-keys: controller.workflows.inspector.builder.colours.*
/**
 * The right-hand form for a picked builder: its name, description and colour, the settings it brings up from its nodes
 * (editing one edits that node), and the nodes themselves, each of which opens its own Inspector.
 */
export default function BuilderPanel({ group, graph, options, disabled, collapsed, invalid, onChange, onNodeChange, onSelectNode, onToggle, onUngroup, onDelete }: {
  group: NodeGroup
  graph: WorkflowGraph
  options: Options
  disabled?: boolean
  collapsed?: boolean
  /** Nodes with validation errors. */
  invalid?: ReadonlySet<string>
  onChange: (patch: GroupPatch) => void
  onNodeChange: (nodeId: string, config: Record<string, unknown>) => void
  onSelectNode: (id: string) => void
  onToggle: () => void
  onUngroup: () => void
  onDelete: () => void
}) {
  const tw = useTranslations('controller.workflows')
  const words = useNodeText()
  const pathWords = usePathWords()
  const [picked, setPicked] = useState('')
  const members = useMemo(() => memberTree(graph, group.nodes), [graph, group.nodes])
  const declared = useMemo(() => workflowInputs(graph), [graph])
  const ndv = useMemo<NdvCtx>(() => ({
    scope: scopeOfSample(null, fallbackInput(graph)),
    target: null,
    nodeKeys: Object.fromEntries(graph.nodes.map(n => [n.id, nodeSpec(n.type)?.outputs?.map(o => o.key) ?? []])),
  }), [graph])
  const title = group.label?.trim() || tw('canvas.builder.untitled')
  /** A node under an agent as a tool: its tool-only fields show and its text fields can be left to the model. */
  const asTool = (n: WorkflowNode) => graph.edges.some(e => e.from === n.id && e.kind === 'tool')
  const modelFills = (n: WorkflowNode) => asTool(n) && !nodeSpec(n.type)?.builtinTool
  const exposed = group.exposed ?? []

  /** Two members with one name are told apart by their ids. */
  const nameOf = (node: WorkflowNode) => {
    const name = subNodeTitle(node, words)
    return members.filter(m => subNodeTitle(m.node, words) === name).length > 1 ? `${name} · ${node.id}` : name
  }
  const settings = exposed.flatMap(entry => {
    const node = graph.nodes.find(n => n.id === entry.node)
    const spec = node && nodeSpec(node.type)
    const own = spec?.fields.find(f => f.key === entry.field)
    if (!node || !spec || !own) return []
    // A field its node hides for now (another setting rules it out) is listed without a control.
    const shown = visibleFields(node, spec.fields, { asTool: asTool(node) }).find(f => f.key === entry.field)
    const label = entry.label || words.fieldLabel(node.type, own)
    return [{ entry, node, label, field: shown && { ...localField(node, shown, words, tw), label } }]
  })
  const addable = members.flatMap(({ node }) => {
    const fields = visibleFields(node, nodeSpec(node.type)?.fields ?? [], { asTool: asTool(node) })
      .filter(f => !exposed.some(e => e.node === node.id && e.field === f.key))
      .map(f => ({ value: f.key, label: words.fieldLabel(node.type, f) }))
    return fields.length ? [{ node, fields }] : []
  })
  const adding = addable.find(a => a.node.id === picked)
  const add = (field: string) => {
    if (!adding || !field) return
    onChange({ exposed: [...exposed, { node: adding.node.id, field }] })
    setPicked('')
  }
  const remove = (gone: ExposedSetting) => onChange({ exposed: exposed.filter(e => e.node !== gone.node || e.field !== gone.field) })

  return (
    <NdvContext.Provider value={ndv}>
      <div className="space-y-4 break-words" data-testid="builder-panel">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground" title={title}>{title}</p>
            <p className="mt-0.5 truncate text-xs text-foreground-muted">{tw('inspector.builder.title')} · {tw('canvas.builder.count', { count: group.nodes.length })}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <IconButton icon={collapsed ? ChevronRight : ChevronDown} label={collapsed ? tw('canvas.builder.expand') : tw('canvas.builder.collapse')} tooltipPosition="left" onClick={onToggle} />
            {!disabled && <IconButton icon={Ungroup} label={tw('canvas.builder.ungroup')} tooltipPosition="left" onClick={onUngroup} />}
            {!disabled && <IconButton icon={Trash2} label={tw('canvas.builder.delete')} tooltipPosition="left" variant="danger" onClick={onDelete} />}
          </div>
        </div>

        <label className="block space-y-1 text-xs text-foreground-muted">
          <span className="block">{tw('canvas.builder.name')}</span>
          <TextInput aria-label={tw('canvas.builder.name')} disabled={disabled} maxLength={MAX_GROUP_LABEL} placeholder={tw('canvas.builder.untitled')} value={group.label ?? ''} onChange={e => onChange({ label: e.target.value })} />
        </label>
        <label className="block space-y-1 text-xs text-foreground-muted">
          {tw('inspector.builder.description')}
          <TextArea aria-label={tw('inspector.builder.description')} disabled={disabled} rows={2} maxLength={MAX_GROUP_DESCRIPTION} placeholder={tw('inspector.builder.descriptionHint')} value={group.description ?? ''} onChange={e => onChange({ description: e.target.value })} />
        </label>
        <div className="space-y-1 text-xs text-foreground-muted">
          <span className="block">{tw('inspector.builder.colour')}</span>
          <div role="radiogroup" aria-label={tw('inspector.builder.colour')} className="flex flex-wrap gap-1.5">
            {GROUP_COLORS.map(c => {
              const on = (group.color ?? 'violet') === c
              return (
                <button key={c} type="button" role="radio" aria-checked={on} aria-label={tw(`inspector.builder.colours.${c}`)} title={tw(`inspector.builder.colours.${c}`)} disabled={disabled} onClick={() => onChange({ color: c })} className={`flex h-control w-9 items-center justify-center rounded-lg border bg-surface hover:bg-surface-secondary disabled:opacity-60 ${FOCUS} ${on ? 'border-accent-500' : 'border-border-default'}`}>
                  <span className={`h-3.5 w-3.5 rounded-full ${GROUP_STYLES[c].swatch}`} aria-hidden />
                </button>
              )
            })}
          </div>
        </div>

        <section className="space-y-3 border-t border-border-default pt-3" aria-label={tw('inspector.builder.settings')} data-testid="builder-settings">
          <h4 className={SECTION_TITLE}>{tw('inspector.builder.settings')}</h4>
          {!settings.length && <p className="text-xs text-foreground-muted">{tw('inspector.builder.noSettings')}</p>}
          {settings.map(({ entry, node, label, field }) => (
            <div key={`${node.id}.${entry.field}`} className="space-y-1 text-xs text-foreground-muted" data-testid={`builder-setting-${node.id}-${entry.field}`}>
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 truncate text-foreground" title={label}>{label}</span>
                {field?.required && <Badge tone="blue">{tw('inspector.required')}</Badge>}
                <button type="button" className={`ms-auto min-w-0 max-w-[45%] truncate rounded border border-border-default bg-surface px-1.5 py-0.5 text-[11px] hover:bg-surface-secondary ${FOCUS}`} title={nameOf(node)} onClick={() => onSelectNode(node.id)}>
                  {nameOf(node)}
                </button>
                {!disabled && <IconButton icon={X} label={tw('inspector.builder.removeSetting', { name: label })} tooltipPosition="left" onClick={() => remove(entry)} />}
              </div>
              {field ? (
                <ParamField spec={field} value={node.config?.[field.key]} onChange={v => onNodeChange(node.id, { ...node.config, [field.key]: v })} options={options} disabled={disabled} config={node.config} graph={graph} nodeId={node.id} paths={inputPaths(graph, node.id, pathWords)} inputs={declared} onPatchConfig={p => onNodeChange(node.id, { ...node.config, ...p })} fromAI={modelFills(node)} />
              ) : (
                <p className="text-[11px]">{tw('inspector.builder.unused')}</p>
              )}
              {field?.help && field.kind !== 'args' && <p className="text-[11px]">{field.help}</p>}
            </div>
          ))}
          {!disabled && (exposed.length >= MAX_EXPOSED ? (
            <p className="text-[11px] text-foreground-muted">{tw('inspector.builder.settingsFull', { count: MAX_EXPOSED })}</p>
          ) : (
            <div className="space-y-1.5 text-xs text-foreground-muted">
              <span className="block">{tw('inspector.builder.addSetting')}</span>
              <AdminSelect ariaLabel={tw('inspector.builder.settingNode')} className="w-full" value={picked} onChange={setPicked} options={[{ value: '', label: tw('inspector.builder.settingNode') }, ...addable.map(a => ({ value: a.node.id, label: nameOf(a.node) }))]} />
              {adding && <AdminSelect ariaLabel={tw('inspector.builder.settingField')} className="w-full" value="" onChange={add} options={[{ value: '', label: tw('inspector.builder.settingField') }, ...adding.fields]} />}
            </div>
          ))}
        </section>

        <section className="space-y-2 border-t border-border-default pt-3" aria-label={tw('inspector.builder.nodes')} data-testid="builder-members">
          <h4 className={SECTION_TITLE}>{tw('inspector.builder.nodes')}</h4>
          <ul className="space-y-1">
            {members.map(({ node, depth }) => {
              const spec = nodeSpec(node.type)
              const Icon = spec ? iconFor(spec) : CATEGORY_ICON.logic
              return (
                <li key={node.id} style={{ paddingLeft: depth * 16 }}>
                  <button type="button" className={`flex h-control w-full items-center gap-2 rounded-lg border border-border-default bg-surface px-3 text-start text-sm text-foreground hover:bg-surface-secondary ${FOCUS}`} onClick={() => onSelectNode(node.id)}>
                    <Icon size={14} className="shrink-0 text-foreground-muted" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{nameOf(node)}</span>
                    {invalid?.has(node.id) && <TriangleAlert size={13} className="shrink-0 text-red-600 dark:text-red-400" aria-hidden />}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      </div>
    </NdvContext.Provider>
  )
}
