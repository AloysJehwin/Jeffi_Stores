import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { currentOperation, nodeSpec, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import type { WorkflowNode } from '@controller/lib/outreach/workflows/types'

// The node manifest's words in the viewer's language, looked up by node type; the manifest's English is the fallback.
// A string most nodes share sits under nodeFields / nodeOutputs, a node's own under nodes.<type>.
// i18n-keys: controller.workflows.nodes.*
// i18n-keys: controller.workflows.nodeFields.*
// i18n-keys: controller.workflows.nodeOutputs.*

/** "whatsapp.template" -> "whatsappTemplate": keys carry no dots. */
export const textKey = (raw: string): string => raw.replace(/[^A-Za-z0-9]+([A-Za-z0-9])?/g, (_, c: string | undefined) => (c ?? '').toUpperCase())

type Translate = { (key: string): string; has(key: string): boolean }

export function nodeText(t: Translate) {
  const pick = (fallback: string, ...keys: string[]): string => {
    const key = keys.find(k => t.has(k))
    return key ? t(key) : fallback
  }
  const own = (type: string) => `nodes.${textKey(type)}`
  // The shared nodeFields words were written for the app nodes; an n8n core node's "mode" is not a Wait's.
  const shared = (type: string, at: string): string[] => (nodeSpec(type)?.items ? [] : [`nodeFields.${at}`])
  const optionLabel = (type: string, field: Pick<FieldSpec, 'key'>, option: { value: string; label: string }): string => {
    const at = `${textKey(field.key)}.options.${textKey(option.value) || 'none'}`
    return pick(option.label, `${own(type)}.fields.${at}`, ...shared(type, at))
  }
  const nodeName = (type: string, saved?: string | null): string => {
    const text = saved?.trim()
    const standard = nodeSpec(type)?.label
    return text && text !== standard ? text : pick(standard ?? type, `${own(type)}.label`)
  }
  return {
    label: (type: string): string => pick(nodeSpec(type)?.label ?? type, `${own(type)}.label`),
    description: (type: string): string => pick(nodeSpec(type)?.description ?? '', `${own(type)}.description`),
    /** A node's own name: the saved one, translated while it is still the manifest's default. */
    name: nodeName,
    fieldLabel: (type: string, field: Pick<FieldSpec, 'key' | 'label'>): string =>
      pick(field.label, `${own(type)}.fields.${textKey(field.key)}.label`, ...shared(type, `${textKey(field.key)}.label`)),
    fieldHelp: (type: string, field: Pick<FieldSpec, 'key' | 'help'>): string | undefined =>
      field.help ? pick(field.help, `${own(type)}.fields.${textKey(field.key)}.help`, ...shared(type, `${textKey(field.key)}.help`)) : undefined,
    optionLabel,
    /** What the node does, as the app and its operation: "WhatsApp: Send template". A node without operations is its label. */
    operation: (node: Pick<WorkflowNode, 'type' | 'config'>): string | null => {
      const spec = nodeSpec(node.type)
      const op = spec && currentOperation(spec, node.config ?? {})
      return op ? optionLabel(node.type, { key: 'operation' }, { value: op.value, label: op.label }) : null
    },
    /** A node's title on the canvas: the name it was given, else its label with its operation. */
    title: (node: Pick<WorkflowNode, 'type' | 'label' | 'config'>): string => {
      const label = nodeName(node.type, node.label)
      const spec = nodeSpec(node.type)
      const op = spec && currentOperation(spec, node.config ?? {})
      const text = node.label?.trim()
      if (!op || (text && text !== spec?.label)) return label
      return `${label}: ${optionLabel(node.type, { key: 'operation' }, { value: op.value, label: op.label })}`
    },
    outputHelp: (type: string, output: { key: string; help: string }): string =>
      pick(output.help, `${own(type)}.outputs.${textKey(output.key)}`, `nodeOutputs.${textKey(output.key)}`),
  }
}

export type NodeText = ReturnType<typeof nodeText>

export function useNodeText(): NodeText {
  const t = useTranslations('controller.workflows')
  return useMemo(() => nodeText(t as unknown as Translate), [t])
}
