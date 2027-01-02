import 'server-only'
import type { AgentKit } from '@/lib/admin-agent/kit'
import type { AgentActor } from '@/lib/admin-agent/permissions'
import { AREA_LABELS, ROLE_LABELS, type ControllerArea, type ControllerRole, type ControllerScope } from '@/lib/controller-auth/roles'
import { CONTROLLER_TOOLS } from './tools'
import { loadHistory, saveReply } from './conversations'

// The controller assistant's toolkit for the shared engine (infra/shared/store-core/src/lib/admin-agent): read-only tools
// gated by the member's controller scopes. The actor's `adminId` carries the controller member's id and `scopes` their
// effective controller scopes.

const SCOPE_BY_TOOL = new Map(CONTROLLER_TOOLS.map(t => [t.name, t.scope]))

/** Write implies read, as hasControllerScope does. */
const holds = (actor: AgentActor, scope: ControllerScope) =>
  actor.scopes.includes(scope) || (scope.endsWith(':read') && actor.scopes.includes(scope.replace(/:read$/, ':write')))

export function controllerToolAllowed(name: string, actor: AgentActor): boolean {
  const scope = SCOPE_BY_TOOL.get(name)
  return !!scope && holds(actor, scope)
}

export function describeControllerCapabilities(actor: AgentActor): string {
  const role = ROLE_LABELS[actor.role as ControllerRole] ?? actor.role
  const areas = new Map<ControllerArea, boolean>()
  for (const t of CONTROLLER_TOOLS) {
    const area = t.scope.split(':')[0] as ControllerArea
    areas.set(area, (areas.get(area) ?? false) || holds(actor, t.scope))
  }
  const list = (want: boolean) => [...areas].filter(([, v]) => v === want).map(([a]) => AREA_LABELS[a]).sort().join(', ')
  const lines = [`## This team member's access`, `Role: **${role}**. You can only read for now; changes are made on the controller's own pages.`, `- Can look up: ${list(true) || 'nothing'}.`]
  const none = list(false)
  if (none) lines.push(`- No access to: ${none}. Don't call those tools; say their role doesn't include it.`)
  return lines.join('\n')
}

function systemPrompt(): string {
  const today = new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  return `You are the Jeffi Stores controller assistant. You help a platform team member run the platform from the controller panel: how stores, billing, spend, support, infrastructure and domains are doing.

Today is ${today} (Asia/Kolkata). Money is in rupees: write ₹12,500, never INR 12500 or $.

## How to work
- You know nothing about the platform except what tools return. Look it up before answering. Never invent store names, numbers or ids; if a tool returns nothing, say so.
- You can only read for now. You cannot change anything. When the member wants a change (approve a store, suspend one, reply to support, refund, edit pricing), say what you found and point them to the page that does it, using the link the tool gave.
- Run independent lookups in parallel. If a tool fails, read the error, fix the input and retry once; otherwise say briefly what failed.
- If a tool says the member's role lacks access, say so plainly; do not try another way round it.

## Answers
- Plain words, Indian English. Lead with the answer. Short sentences, bullets and numbers; no filler, no restating the question. Never use emojis.
- Show lists and numbers with the render_ui tool, then add at most a sentence or two of text. Use stats for headline numbers (with the change against the previous period), table for lists of stores, tickets or domains, callout for warnings. Do not repeat in prose what render_ui shows. Copy ids and links only from tool results.
- Every tool result has a link to the controller page where the member can act on it. Offer it as an action on the card or a button, e.g. "Open Approvals" or "Open Billing".
- Say which period you looked at, and compare with the previous one when the tool gives it.`
}

export const CONTROLLER_KIT: AgentKit = {
  id: 'controller',
  aiFeature: 'admin_agent',
  storeFlows: false,
  tools: CONTROLLER_TOOLS,
  getTool: name => CONTROLLER_TOOLS.find(t => t.name === name) ?? null,
  toolAllowed: controllerToolAllowed,
  describeCapabilities: describeControllerCapabilities,
  coreTools: new Set(CONTROLLER_TOOLS.map(t => t.name)),
  toolGroups: [],
  claudePrompt: async () => systemPrompt(),
  // Few enough to describe them all; only the drawing tool's longer manual waits.
  toolLoading: { loaded: new Set([...CONTROLLER_TOOLS.map(t => t.name), 'render_ui']), areaOf: () => 'drawing', notes: () => ({}) },
  plainPrompt: async () => systemPrompt(),
  loadHistory,
  saveReply: (actor, conversationId, reply) => saveReply(actor.adminId, conversationId, reply),
}

/** The engine actor for a signed-in controller member. */
export const controllerActor = (s: { userId: string; role: string }, scopes: readonly string[]): AgentActor => ({ adminId: s.userId, role: s.role, scopes: [...scopes] })
