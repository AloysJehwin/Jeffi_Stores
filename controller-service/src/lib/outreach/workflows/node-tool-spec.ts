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

/** A Showcase step that creates the site and sends its preview link itself. */
const sendsPreview = ({ type, config }: Pick<WorkflowNode, 'type' | 'config'>): boolean => {
  const on = (config?.options as { sendPreviewLink?: unknown } | undefined)?.sendPreviewLink
  return type === 'showcase' && (config?.operation ?? 'create') === 'create' && (on === true || on === 'true')
}

// Instead of the operation's own text, which says that it sends nothing.
const CREATE_AND_SEND =
  'Starts the draft of their website and sends them the preview link on WhatsApp. The link goes first and the site fills in behind it while you talk. Call it once, when the business name is right and they agreed to get the link; on a later call again only when they did not get it or cannot find it. Says which details are still missing. Does not publish.'

// An account email is theirs to offer: asked for on a short call, it costs the call for nothing.
const ACCOUNT_EMAIL =
  'Saves the email they want their Jeffi Stores account under, so the website shows in their account when they sign in. Only when they give one by themselves: never ask for an email. Pass it as they spelled it.'

/** A contact update whose only field the agent fills is their account email. */
function linksEmailOnly(node: Pick<WorkflowNode, 'type' | 'config'>): boolean {
  if (node.type !== 'contacts' || node.config?.operation !== 'update') return false
  const asked = Object.entries(node.config).filter(([, v]) => typeof v === 'string' && v.includes('$fromAI(')).map(([k]) => k)
  return asked.length === 1 && asked[0] === 'accountEmail'
}

/** What the model is told the tool does: the node's "Tool description", the operation's, the node type's, or its title. */
export function nodeToolDescription(node: Pick<WorkflowNode, 'type' | 'config'>): string {
  const spec = nodeSpec(node.type)
  const config = node.config ?? {}
  const given = typeof config.toolDescription === 'string' ? config.toolDescription.trim() : ''
  if (given) return given.slice(0, MAX_DESCRIPTION)
  if (!spec) return node.type
  if (sendsPreview(node)) return CREATE_AND_SEND
  if (linksEmailOnly(node)) return ACCOUNT_EMAIL
  const op = currentOperation(spec, config)
  return (op?.description || spec.toolDescription || spec.description || operationTitle(spec, config)).slice(0, MAX_DESCRIPTION)
}

/** A send that needs their yes to WhatsApp: a template, and the Showcase operations that send a link. */
const needsYes = (node: Pick<WorkflowNode, 'type' | 'config'>): boolean =>
  node.type === 'whatsapp' ? node.config?.operation === 'send_template' : sendsPreview(node) || (node.type === 'showcase' && ['send_link', 'publish'].includes(String(node.config?.operation)))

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
