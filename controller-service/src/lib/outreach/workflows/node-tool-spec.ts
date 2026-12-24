import type { CustomToolSpec } from '../agent/types'
import { fromAIParams, fromAISchema } from './expr/from-ai'
import { currentOperation, nodeSpec, operationTitle, toolable } from './node-manifest'
import type { WorkflowNode } from './types'

// Any node marked usableAsTool can hang under an AI Agent (edge kind `tool`, n8n's ai_tool): the agent sees it as one tool whose
// parameters are the node's $fromAI() keys. Light and browser-safe (attach.ts and validation import it); node-tool.ts runs it.

const MAX_DESCRIPTION = 500

/** The name the model calls the tool by: the node's "Tool name", else its label, else "<service>_<operation>", made a valid name. */
export function nodeToolName(node: Pick<WorkflowNode, 'type' | 'label' | 'config'>): string {
  const spec = nodeSpec(node.type)
  const given = typeof node.config?.toolName === 'string' ? node.config.toolName.trim() : ''
  // A name typed as a valid one (recordConsent) is kept as written: a skill's prompt calls it by that name.
  if (/^[A-Za-z][A-Za-z0-9_]{1,39}$/.test(given)) return given
  const base = given || node.label?.trim() || (spec ? operationTitle(spec, node.config ?? {}) : node.type)
  const words = base.replace(/[^A-Za-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  let name = words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join('')
  if (!/^[a-z]/.test(name)) name = `t${name}`
  return name.slice(0, 40).padEnd(2, '_')
}

/** What the model is told the tool does: the node's "Tool description", the operation's, the node type's, or its title. */
export function nodeToolDescription(node: Pick<WorkflowNode, 'type' | 'config'>): string {
  const spec = nodeSpec(node.type)
  const config = node.config ?? {}
  const given = typeof config.toolDescription === 'string' ? config.toolDescription.trim() : ''
  if (given) return given.slice(0, MAX_DESCRIPTION)
  if (!spec) return node.type
  const op = currentOperation(spec, config)
  return (op?.description || spec.toolDescription || spec.description || operationTitle(spec, config)).slice(0, MAX_DESCRIPTION)
}

/** A send that needs their yes to WhatsApp: a template, and the Showcase operations that send a link. */
const needsYes = ({ type, config }: Pick<WorkflowNode, 'type' | 'config'>): boolean =>
  type === 'whatsapp'
    ? config?.operation === 'send_template'
    : type === 'showcase' && (config?.operation === 'send_link' || config?.operation === 'publish' || (config?.options as { sendPreviewLink?: unknown } | undefined)?.sendPreviewLink === true)

/** The agent-side spec of a node hung as a tool, or null when this node (as configured) cannot be one. */
export function nodeToolSpec(node: WorkflowNode): CustomToolSpec | null {
  const spec = nodeSpec(node.type)
  if (!spec || !toolable(spec, node.config ?? {})) return null
  return {
    nodeId: node.id,
    kind: 'node',
    name: nodeToolName(node),
    description: nodeToolDescription(node),
    inputSchema: fromAISchema(fromAIParams(node.config ?? {})),
    config: { nodeId: node.id },
    ...(needsYes(node) ? { consent: true } : {}),
  }
}
