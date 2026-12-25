// The controller's owner inbox: shapes shared by the API, the controller UI and the owner's Help chat. Client-safe.

export const SUPPORT_CHANNELS = ['whatsapp', 'email', 'chat'] as const
export type SupportChannel = (typeof SUPPORT_CHANNELS)[number]

export const SUPPORT_STATUSES = ['open', 'pending', 'resolved'] as const
export type SupportStatus = (typeof SUPPORT_STATUSES)[number]

/** Inbox views: unassigned open ones first, the caller's, every open or pending one, resolved. */
export const SUPPORT_VIEWS = ['unassigned', 'mine', 'open', 'pending', 'resolved', 'all'] as const
export type SupportView = (typeof SUPPORT_VIEWS)[number]

export type MessageSender = 'owner' | 'admin' | 'system'
export type MessageKind = 'message' | 'note'
/** captured: stored as sent with provider 'capture' outside production; nothing left (the status column has no such value). */
export type MessageStatus = 'received' | 'sending' | 'sent' | 'failed' | 'internal' | 'captured'

export const CHANNEL_LABEL: Record<SupportChannel, string> = { whatsapp: 'WhatsApp', email: 'Email', chat: 'Help chat' }
export const STATUS_LABEL: Record<SupportStatus, string> = { open: 'Open', pending: 'Pending', resolved: 'Resolved' }
export const VIEW_LABEL: Record<SupportView, string> = {
  unassigned: 'Unassigned',
  mine: 'Mine',
  open: 'Open',
  pending: 'Pending',
  resolved: 'Resolved',
  all: 'All',
}

export interface SupportAttachment {
  name: string | null
  mime: string | null
  size: number | null
}

export interface OwnerConversation {
  id: string
  ownerId: string | null
  ownerName: string | null
  ownerEmail: string | null
  tenantId: string | null
  tenantName: string | null
  tenantSlug: string | null
  channel: SupportChannel
  subject: string | null
  contactName: string | null
  contactPhone: string | null
  contactEmail: string | null
  status: SupportStatus
  /** controller_users.id (null until controller users exist; never an admins.id). */
  assigneeId: string | null
  assigneeName: string | null
  /** Inside WhatsApp's 24-hour window: free text goes out; outside it, the approved support template. */
  waWindowOpen: boolean
  unread: number
  lastMessageAt: string | null
  lastMessage: { sender: MessageSender; kind: MessageKind; text: string; at: string } | null
  createdAt: string
}

export interface OwnerMessage {
  id: string
  conversationId: string
  sender: MessageSender
  kind: MessageKind
  channel: SupportChannel
  body: string
  /** controller_users.id of a team author; null until controller users exist. */
  authorId: string | null
  authorName: string | null
  status: MessageStatus
  error: string | null
  aiDrafted: boolean
  /** Went out as an approved WhatsApp template (outside the 24-hour window, or one picked from Templates). */
  viaTemplate: boolean
  attachments: SupportAttachment[]
  createdAt: string
}

export interface CannedReply {
  id: string
  title: string
  body: string
  updatedAt: string
}

export type SupportCounts = Partial<Record<SupportView, number>>

/** GET /api/admin/ecom/support/conversations */
export interface ConversationListResponse {
  conversations: OwnerConversation[]
  counts: SupportCounts
  nextCursor: string | null
}

/** GET /api/admin/ecom/support/conversations/[id] */
export interface ConversationDetailResponse {
  conversation: OwnerConversation
  messages: OwnerMessage[]
}

/** POST /api/admin/ecom/support/conversations/[id]/messages and .../retry */
export interface SendMessageResponse {
  message: OwnerMessage
  conversation: OwnerConversation
}

/** A store in the inline search dropdown (link a conversation, open a Tenant 360). */
export interface TenantOption {
  id: string
  slug: string
  name: string
  status: string
  ownerEmail: string | null
}

/** The owner's Help chat (GET/POST /api/ecom/support): the owner never sees notes or who on the team wrote. */
export interface HelpChatMessage {
  id: string
  from: 'owner' | 'team'
  body: string
  channel: SupportChannel
  at: string
}

export interface HelpChatResponse {
  conversationId: string | null
  status: SupportStatus | null
  messages: HelpChatMessage[]
}

export const TENANT_ACTIONS = ['resend_email', 'retry_provisioning', 'extend_trial'] as const
export type TenantAction = (typeof TENANT_ACTIONS)[number]
export const RESENDABLE_EMAILS = ['welcome', 'verification'] as const
export type ResendableEmail = (typeof RESENDABLE_EMAILS)[number]
export const RESEND_LABEL: Record<ResendableEmail, string> = { welcome: 'Welcome (store is live)', verification: 'Verification (application approved)' }

export const MAX_BODY = 4000
export const MAX_TRIAL_EXTENSION_DAYS = 30

/** One provisioning step on the Tenant 360 timeline (flattened from lib/provisioning/pipeline-view). */
export interface Tenant360Step {
  id: string
  label: string
  /** pending|running|success|failed|skipped|warning|backoff, as pipeline-view reports it. */
  status: string
  startedAt: string | null
  durationMs: number | null
  attempts: number
  detail: string | null
}

export interface Tenant360TrialLine {
  id: string
  kind: string
  label: string
  trialEndsAt: string | null
  /** On an autopay subscription: Razorpay's first charge is fixed, so the trial can't move from here. */
  onSubscription: boolean
}

/** Everything the Tenant 360 view shows for one store (lib/owner-support/tenant360.ts). */
export interface Tenant360 {
  tenant: {
    id: string
    slug: string
    name: string
    status: string
    plan: string | null
    services: string[]
    createdAt: string
    storeUrl: string | null
    adminUrl: string | null
    region: string | null
  }
  owners: { id: string; email: string; name: string | null; phone: string | null }[]
  health: {
    status: string
    /** null when the fleet couldn't be read (AWS unreachable). */
    serversRunning: number | null
    podsReady: number | null
    podsTotal: number | null
    note: string | null
  }
  provisioning: {
    job: { id: string; status: string; step: string; attempts: number; lastError: string | null; nextAttemptAt: string | null; updatedAt: string | null } | null
    runStatus: string | null
    progress: { done: number; total: number } | null
    steps: Tenant360Step[]
    canRetry: boolean
  }
  billing: {
    subscription: { status: string; interval: string; amountPaise: number; currentEnd: string | null; paymentMethod: string | null } | null
    monthlyPaise: number
    lines: { id: string; kind: string; label: string; status: string; amountPaise: number; trialEndsAt: string | null }[]
    trials: Tenant360TrialLine[]
  }
  wallet: { balance: number; minBalance: number; currency: string; recent: { type: string; category: string; amount: number; note: string | null; at: string }[] } | null
  kyc: { status: string | null; businessName: string | null; reviewedAt: string | null; reviewerNote: string | null; approvals: { service: string; status: string }[] }
  numbers: { channel: string; audience: string; sender: string; status: string }[]
  conversations: OwnerConversation[]
  /** The store's own recent messages (its message log); null when its database couldn't be reached. */
  recentMessages: { channel: string; direction: string; to: string | null; kind: string | null; status: string | null; at: string }[] | null
  emails: { kind: ResendableEmail; available: boolean; reason: string | null }[]
}

/** POST /api/admin/ecom/support/tenants/[id]/actions */
export type TenantActionRequest =
  | { action: 'resend_email'; email: ResendableEmail }
  | { action: 'retry_provisioning'; fromStep?: string }
  | { action: 'extend_trial'; lineId: string; days: number; reason: string }

export interface TenantActionResponse {
  ok: boolean
  message: string
}
