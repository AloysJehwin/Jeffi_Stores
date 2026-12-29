import { nodeSpec, refKind, visibleFields } from './node-manifest'
import { LEAD_TEMPLATES } from './lead-templates'
import { isMainEdge, type WorkflowGraph, type WorkflowNode } from './types'
import showcaseWhatsapp from './templates/showcase-whatsapp.json'
import showcaseCall from './templates/showcase-call.json'
import reviewAfterDelivery from './templates/review-after-delivery.json'
import codConfirm from './templates/cod-confirm.json'
import supportTriage from './templates/support-triage.json'
import leadQualificationTeam from './templates/lead-qualification-team.json'
import feedbackPulse from './templates/feedback-pulse.json'
import orderHelpDesk from './templates/order-help-desk.json'
import hotLeadRouting from './templates/hot-lead-routing.json'
import ownerTrialEnding from './templates/owner-trial-ending.json'
import ownerWalletLow from './templates/owner-wallet-low.json'
import ownerKybRejected from './templates/owner-kyb-rejected.json'
import ownerSetupStalled from './templates/owner-setup-stalled.json'
import ownerWhatsappUnlinked from './templates/owner-whatsapp-unlinked.json'
import abandonedCheckoutRecovery from './templates/abandoned-checkout-recovery.json'
import paymentFailedRecovery from './templates/payment-failed-recovery.json'
import leadNurtureDrip from './templates/lead-nurture-drip.json'
import demoBookingReminders from './templates/demo-booking-reminders.json'
import npsSurvey from './templates/nps-survey.json'
import websiteLeadCapture from './templates/website-lead-capture.json'
import customerReactivation from './templates/customer-reactivation.json'
import invoicePaymentReminders from './templates/invoice-payment-reminders.json'
import newStoreWelcomeSeries from './templates/new-store-welcome-series.json'
import kybPendingChaser from './templates/kyb-pending-chaser.json'
import storeInactiveWinback from './templates/store-inactive-winback.json'
import incidentEscalation from './templates/incident-escalation.json'
import workflowFailureAlerts from './templates/workflow-failure-alerts.json'
import dailyOpsDigest from './templates/daily-ops-digest.json'
import newSignupCrmSync from './templates/new-signup-crm-sync.json'
import supportSlaEscalation from './templates/support-sla-escalation.json'
import showcaseCallback from './templates/showcase-callback.json'
import inboundCallRouter from './templates/inbound-call-router.json'
import showcaseShortCalls from './templates/showcase-short-calls.json'

// Builtin starting graphs. Each is an export file (portable.ts, format jeffi-workflow v1) with a `template` block: the
// category and what the sample needs from an installation. Agents are named by slug in the files; the JSON is imported
// statically (the app is bundled, nothing is read at runtime). Pure data: no DB here, so the store can import it.

export const REQUIREMENT_KINDS = ['agent', 'list', 'whatsapp_template', 'sms_template', 'workflow', 'secret'] as const
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number]

/** One thing a sample needs from this installation, by name (an agent slug, a list or template name, a secret name). */
export interface TemplateRequirement {
  kind: RequirementKind
  name: string
}

export interface TemplateFile {
  format: 'jeffi-workflow'
  v: 1
  template: { id: string; name: string; description: string; category: string; trigger: string; requirements: TemplateRequirement[] }
  workflow: { name: string; description: string; settings: Record<string, unknown>; graph: WorkflowGraph }
  requires: { agents: string[]; lists: string[]; templates: string[]; workflows: string[]; secrets: string[] }
}

export interface TemplateIds {
  /** outreach_skills.id of the stock showcase-offer agent; '' when this store has none (the node then asks for an agent). */
  showcaseAgentId: string
  /** The store's stock agents by slug (outreach_skills.slug -> id). A template uses the ones it finds and leaves the rest empty. */
  agents?: Readonly<Record<string, string>>
}

export interface WorkflowTemplate {
  key: string
  name: string
  description: string
  category: string
  /** The trigger node's type, for the picker. */
  trigger: string
  requirements: TemplateRequirement[]
  /** The export file as shipped. */
  file: TemplateFile
  build: (ids: TemplateIds) => WorkflowGraph
}

const secretRe = /\{\{\s*secrets\.([A-Za-z0-9_]+)/g
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** What a graph needs from an installation, read from the node fields the manifest marks as references. Sorted, no repeats. */
export function detectRequirements(graph: WorkflowGraph): TemplateRequirement[] {
  const seen = new Map<string, TemplateRequirement>()
  const add = (kind: RequirementKind, name: string) => {
    if (name) seen.set(`${kind}:${name}`, { kind, name })
  }
  for (const n of graph.nodes) {
    const spec = nodeSpec(n.type)
    // The fields this node's operation shows: a key repeated per operation counts once.
    for (const f of spec ? visibleFields(spec, n.config ?? {}) : []) {
      const v = n.config?.[f.key]
      const kind = refKind(f)
      if (f.secretName) add('secret', str(v).includes('{{') ? '' : str(v))
      else if (kind === 'skill') add('agent', str(v))
      else if (kind === 'agents') for (const a of Array.isArray(v) ? v : []) add('agent', str(a))
      else if (kind === 'list') add('list', str(v))
      // A {{template}} picks the workflow at run time (an inbound call router): nothing to install.
      else if (kind === 'workflow') add('workflow', str(v).includes('{{') ? '' : str(v))
      else if (kind === 'workflows') for (const w of Array.isArray(v) ? v : []) add('workflow', str(w))
      // A bare lead template is the platform's, filled by the outreach tool: a store has nothing to install.
      else if (kind === 'template') add('whatsapp_template', LEAD_TEMPLATES.includes(str(v)) ? '' : str(v))
      else if (kind === 'sms_template') add('sms_template', str(v))
    }
  }
  for (const m of JSON.stringify(graph.nodes).matchAll(secretRe)) add('secret', m[1])
  const order = (r: TemplateRequirement) => REQUIREMENT_KINDS.indexOf(r.kind)
  return [...seen.values()].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name))
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

/** The file's graph for this installation: agent slugs become ids ('' when missing), lists of agents keep only the ones found. */
function materialize(file: TemplateFile, ids: TemplateIds): WorkflowGraph {
  const graph = clone(file.workflow.graph)
  const agentId = (slug: string) => (slug === 'showcase-offer' ? ids.showcaseAgentId || ids.agents?.[slug] || '' : ids.agents?.[slug] ?? '')
  const dropped = new Map<string, Set<string>>()
  for (const n of graph.nodes as WorkflowNode[]) {
    const spec = nodeSpec(n.type)
    for (const f of spec ? visibleFields(spec, n.config ?? {}) : []) {
      const v = n.config?.[f.key]
      if (f.kind === 'skill' && str(v)) n.config[f.key] = agentId(str(v))
      else if (f.kind === 'agents' && Array.isArray(v)) {
        n.config[f.key] = v.map(str).filter(slug => slug && agentId(slug))
        for (const slug of v.map(str)) if (slug && !agentId(slug)) dropped.set(n.id, (dropped.get(n.id) ?? new Set()).add(slug))
      }
    }
  }
  // A supervisor's port exists per listed agent: the branches of an agent this store lacks go with it.
  if (dropped.size) {
    graph.edges = graph.edges.filter(e => !dropped.get(e.from)?.has(e.fromPort))
    const reach = new Set<string>(graph.nodes.filter(n => nodeSpec(n.type)?.trigger).map(n => n.id))
    for (let grew = true; grew; ) {
      grew = false
      // Main edges carry the run; a sub-node stays while its parent does.
      for (const e of graph.edges) {
        if (isMainEdge(e) ? reach.has(e.from) && !reach.has(e.to) : reach.has(e.to) && !reach.has(e.from)) {
          reach.add(isMainEdge(e) ? e.to : e.from)
          grew = true
        }
      }
    }
    graph.nodes = graph.nodes.filter(n => reach.has(n.id))
    graph.edges = graph.edges.filter(e => reach.has(e.from) && reach.has(e.to))
    if (graph.groups) graph.groups = graph.groups.map(g => ({ ...g, nodes: g.nodes.filter(id => reach.has(id)) })).filter(g => g.nodes.length)
  }
  return graph
}

const FILES = [
  showcaseWhatsapp,
  showcaseCall,
  reviewAfterDelivery,
  codConfirm,
  supportTriage,
  leadQualificationTeam,
  feedbackPulse,
  orderHelpDesk,
  hotLeadRouting,
  ownerTrialEnding,
  ownerWalletLow,
  ownerKybRejected,
  ownerSetupStalled,
  ownerWhatsappUnlinked,
  abandonedCheckoutRecovery,
  paymentFailedRecovery,
  leadNurtureDrip,
  demoBookingReminders,
  npsSurvey,
  websiteLeadCapture,
  customerReactivation,
  invoicePaymentReminders,
  newStoreWelcomeSeries,
  kybPendingChaser,
  storeInactiveWinback,
  incidentEscalation,
  workflowFailureAlerts,
  dailyOpsDigest,
  newSignupCrmSync,
  supportSlaEscalation,
  showcaseCallback,
  inboundCallRouter,
  showcaseShortCalls,
] as unknown as TemplateFile[]

export const TEMPLATE_FILES: readonly TemplateFile[] = FILES

export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = FILES.map(file => ({
  key: file.template.id,
  name: file.template.name,
  description: file.template.description,
  category: file.template.category,
  trigger: file.template.trigger,
  requirements: file.template.requirements,
  file,
  build: (ids: TemplateIds) => materialize(file, ids),
}))

export const getWorkflowTemplate = (key: string): WorkflowTemplate | null => WORKFLOW_TEMPLATES.find(t => t.key === key) ?? null

export type TemplateListItem = Pick<WorkflowTemplate, 'key' | 'name' | 'description' | 'trigger' | 'category' | 'requirements'>

/** For the picker: no graph. */
export const listWorkflowTemplates = (): TemplateListItem[] =>
  WORKFLOW_TEMPLATES.map(({ key, name, description, trigger, category, requirements }) => ({ key, name, description, trigger, category, requirements }))

export const EMPTY_GRAPH: WorkflowGraph = { nodes: [], edges: [] }
