// Team WhatsApp: one support timeline per lead (one per phone) on the Team WhatsApp number (sender audience 'team'):
// the workflow's and AI's sends, the lead's replies, the team's messages and notes, and the AI calls. A team member can
// take the lead over from the workflow (its WhatsApp steps wait) and hand it back. Shapes shared by the API and the
// Support UI. Client-safe.

import type { ControllerRole } from '@/lib/controller-auth/roles'

/** The Support API for Team WhatsApp. */
export const TEAM_WA_BASE = '/api/admin/ecom/support/team-whatsapp'

export const TEAM_WA_STATUSES = ['open', 'pending', 'resolved'] as const
export type TeamWaStatus = (typeof TEAM_WA_STATUSES)[number]

/** Inbox views: handed to the caller's team or to them, unassigned, open, pending, resolved, taken over by the team,
 *  still run by a workflow (not taken over, workflow or AI sends in it), all. */
export const TEAM_WA_VIEWS = ['mine', 'team', 'unassigned', 'open', 'pending', 'resolved', 'takenOver', 'automated', 'all'] as const
export type TeamWaView = (typeof TEAM_WA_VIEWS)[number]

export type TeamWaDirection = 'in' | 'out'
export type TeamWaKind = 'text' | 'media' | 'template' | 'note' | 'system' | 'call'
/** Who sent a message: the lead, a team member, a workflow step, the AI (agent replies, calls), or the platform. */
export const TEAM_WA_SENDERS = ['customer', 'team', 'workflow', 'ai', 'system'] as const
export type TeamWaSender = (typeof TEAM_WA_SENDERS)[number]
export type TeamWaMessageStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'received' | 'captured'

export interface TeamWaMedia {
  kind: 'image' | 'video' | 'audio' | 'document' | 'sticker'
  mime: string | null
  name: string | null
  size: number | null
  /** Served by GET .../messages/{id}/media; never a provider URL. */
  url: string | null
}

/** Why sending is blocked for this chat, if it is. */
export type TeamWaBlock = 'no_number' | 'no_consent' | 'opted_out' | 'suppressed' | null

export interface TeamWaConversation {
  id: string
  phone: string
  contactId: string | null
  contactName: string | null
  businessName: string | null
  status: TeamWaStatus
  assigneeRole: ControllerRole | null
  assigneeId: string | null
  assigneeName: string | null
  handoffReason: string | null
  handoffAt: string | null
  /** Set while a team member has taken the lead over: the workflow's WhatsApp steps wait until it is handed back. */
  takenOverAt: string | null
  takenOverBy: string | null
  takenOverByName: string | null
  /** Inside WhatsApp's 24-hour window: free text and media go out; outside it, an approved template only. */
  waWindowOpen: boolean
  waWindowExpiresAt: string | null
  block: TeamWaBlock
  unread: number
  lastMessageAt: string | null
  lastPreview: string | null
  createdAt: string
}

export interface TeamWaMessage {
  id: string
  conversationId: string
  direction: TeamWaDirection
  kind: TeamWaKind
  body: string | null
  templateSlug: string | null
  media: TeamWaMedia | null
  status: TeamWaMessageStatus | null
  error: string | null
  authorId: string | null
  authorName: string | null
  sender: TeamWaSender
  /** A workflow or AI send: the workflow, its name and the run (the run page link). */
  workflowId: string | null
  workflowName: string | null
  runId: string | null
  runHref: string | null
  /** kind 'call': the AI call's summary is the body; these are the rest. */
  call: { id: string; durationS: number | null; outcome: string | null; flags: Record<string, unknown>; href: string } | null
  createdAt: string
}

/** The outreach contact behind a chat: the call that led here and the Showcase site, for the side pane. */
export interface TeamWaContactPane {
  contactId: string
  businessName: string | null
  ownerName: string | null
  category: string | null
  city: string | null
  language: string | null
  status: string
  consentWhatsappAt: string | null
  optedOutAt: string | null
  /** The latest of each flag its calls settled: name → value. */
  flags: Record<string, unknown>
  lastCall: {
    id: string
    startedAt: string | null
    durationS: number | null
    outcome: string | null
    summary: string | null
    /** Each turn: who spoke and what was said. */
    transcript: { role: string; text: string }[]
  } | null
  showcase: { siteId: string; url: string | null } | null
  /** The controller page for the contact (Workflows → Lists). */
  href: string
}

/** GET .../team-whatsapp/status: whether a Team WhatsApp number is bound, for the tab and the hand-off option. */
export interface TeamWaNumberStatus {
  bound: boolean
  /** The platform's own number (not personal data), shown so the team knows which number people write to. */
  number: string | null
  provider: string | null
  pending: boolean
  /** Where it is bound. */
  bindHref: '/providers/numbers#team'
}

/** A chat's name: the person, else their business, else the number. */
export const teamWaName = (c: Pick<TeamWaConversation, 'contactName' | 'businessName' | 'phone'>) => c.contactName || c.businessName || c.phone
