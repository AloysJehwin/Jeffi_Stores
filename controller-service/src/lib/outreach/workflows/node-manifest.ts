import type { WorkflowNode } from './types'
import type { NodeSpec } from './node-manifest/types'
import { AI_NODES } from './node-manifest/ai'
import { CALLABLE_NODES } from './node-manifest/callable'
import { CONNECTOR_NODES } from './node-manifest/connectors'
import { markRetired } from './node-manifest/retired'
import { CONTACT_NODES } from './node-manifest/contact'
import { DATA_NODES } from './node-manifest/data'
import { GOOGLE_NODES, GOOGLE_TOOL_NODES } from './node-manifest/google'
import { FLOW_NODES } from './node-manifest/flow'
import { INBOUND_NODES } from './node-manifest/inbound'
import { INTEGRATION_NODES } from './node-manifest/integration'
import { LIST_NODES } from './node-manifest/lists'
import { LOGIC_NODES } from './node-manifest/logic'
import { MEMORY_NODES } from './node-manifest/memory'
import { MESSAGE_NODES } from './node-manifest/messages'
import { OUTREACH_MAIL_NODES } from './node-manifest/outreach-mail'
import { PARALLEL_NODES } from './node-manifest/parallel'
import { PEOPLE_NODES } from './node-manifest/people'
import { RUN_META_NODES } from './node-manifest/run-meta'
import { SHOWCASE_NODES } from './node-manifest/showcase'
import { STORE_NODES } from './node-manifest/store'
import { TRIGGER_NODES } from './node-manifest/triggers'
import { VOICE_NODES } from './node-manifest/voice'
import { WAIT_NODES } from './node-manifest/wait'
import { WEBHOOK_NODES } from './node-manifest/webhook'
import { ATTACH_NODES } from './node-manifest/attach'
import { specPorts } from './node-manifest/ops'
import { CORE_CORE_NODES } from './node-manifest/core-core'
import { CORE_DATA_NODES } from './node-manifest/core-data'
import { CORE_FILE_NODES } from './node-manifest/core-files'
import { CORE_FLOW_NODES } from './node-manifest/core-flow'
import { CORE_TRIGGER_NODES } from './node-manifest/core-triggers'

// Every node type a workflow can use: palette, inspector form, ports and validation read this; the engine maps each
// type to an executor (nodes/index.ts) and a test keeps the two key sets equal. Entries are one file per category in
// node-manifest/; no runtime imports beyond that folder (the canvas bundles it).

export { NODE_CATEGORIES, type DisplayOptions, type FieldKind, type FieldSpec, type NodeCategory, type NodeSpec, type OperationSpec, type OptionSpec, type SubNodeKind } from './node-manifest/types'
export { attachableAs, currentOperation, nodeWaits, refKind, fieldVisible, forOps, operationTitle, serviceFields, specPorts, TOOL_FIELDS, toolable, visibleFields } from './node-manifest/ops'
export { isOwnerEvent, isStoreEventTrigger, OWNER_TRIGGER_EVENTS, STORE_TRIGGER_EVENTS, type OwnerTriggerEvent } from './node-manifest/triggers'

export const NODE_MANIFEST: Readonly<Record<string, NodeSpec>> = markRetired({
  ...TRIGGER_NODES,
  ...MESSAGE_NODES,
  ...OUTREACH_MAIL_NODES,
  ...VOICE_NODES,
  ...INBOUND_NODES,
  ...WAIT_NODES,
  ...LOGIC_NODES,
  ...FLOW_NODES,
  ...PARALLEL_NODES,
  ...DATA_NODES,
  ...LIST_NODES,
  ...AI_NODES,
  ...MEMORY_NODES,
  ...PEOPLE_NODES,
  ...STORE_NODES,
  ...SHOWCASE_NODES,
  ...CONTACT_NODES,
  ...INTEGRATION_NODES,
  ...CONNECTOR_NODES,
  ...GOOGLE_NODES,
  ...CALLABLE_NODES,
  ...WEBHOOK_NODES,
  ...RUN_META_NODES,
  ...ATTACH_NODES,
  ...GOOGLE_TOOL_NODES,
  // The items engine's n8n core nodes (items/nodes).
  ...CORE_TRIGGER_NODES,
  ...CORE_FLOW_NODES,
  ...CORE_CORE_NODES,
  ...CORE_DATA_NODES,
  ...CORE_FILE_NODES,
})

export const nodeSpec = (type: string): NodeSpec | null => (Object.prototype.hasOwnProperty.call(NODE_MANIFEST, type) ? NODE_MANIFEST[type] : null)

export const nodePorts = (node: Pick<WorkflowNode, 'type' | 'config'> & { settings?: WorkflowNode['settings'] }): string[] => {
  const spec = nodeSpec(node.type)
  if (!spec) return []
  const ports = specPorts(spec, node.config ?? {})
  // n8n's "on error: use error output": any step with exits gets an error exit when its settings ask for one.
  if (node.settings?.onError === 'errorOutput' && ports.length && !spec.trigger && !ports.includes('error') && !ports.includes('failed')) ports.push('error')
  return ports
}

/** The name shown on a node's exit: the user's name for a renamed Switch output, else the exit id. */
export const nodePortLabel = (node: Pick<WorkflowNode, 'type' | 'config'>, port: string): string =>
  nodeSpec(node.type)?.portLabels?.(node.config ?? {})[port] ?? port

/** Tools a `tool` node may run: no call-only tools, nothing that needs a live agent run. */
export const WORKFLOW_TOOL_EXCLUDE: readonly string[] = ['endCall', 'switchLanguage', 'scheduleFollowUp', 'scheduleCallback', 'placeCall', 'setOutcome', 'getJob']
