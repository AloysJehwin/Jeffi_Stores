import type { OwnerConversation, OwnerMessage, SupportChannel, SupportStatus } from './types'
import type { TeamWaContactPane, TeamWaConversation, TeamWaMessage } from '@controller/lib/team-whatsapp/types'

// The one Support inbox over both sources: owner support conversations (Website = the Help chat, email, WhatsApp on
// the ecom number) and Team WhatsApp chats with leads. A person is one owner, else one phone (last ten digits), else
// one email. Status and assignment belong to the person: a change goes to every conversation of theirs still open
// (and to their latest one); the list shows the most urgent status (open, then pending, then resolved).

export const INBOX_BASE = '/api/admin/ecom/support/people'

export const INBOX_VIEWS = ['mine', 'unassigned', 'open', 'pending', 'automated', 'resolved', 'all'] as const
export type InboxView = (typeof INBOX_VIEWS)[number]
export type CountedView = 'mine' | 'unassigned' | 'open' | 'pending' | 'automated'
export type InboxCounts = Record<CountedView, number>

/** Website (the Help chat), WhatsApp, Email: the order of the chips and the switch. */
export const INBOX_CHANNELS = ['chat', 'whatsapp', 'email'] as const satisfies readonly SupportChannel[]

/** The approved template a free-text WhatsApp reply goes out in outside the 24-hour window ("Support reply"). */
export const SUPPORT_REPLY = 'support/reply'

/** The platform number a WhatsApp reply leaves from: ecom (owner support) or team (Team WhatsApp). */
export type WaNumber = 'ecom' | 'team'

export interface InboxPerson {
  key: string
  /** Their latest conversation: the id that opens the person (?c=). */
  id: string
  name: string | null
  /** The store (owners) or the business (leads). */
  store: string | null
  phone: string | null
  email: string | null
  ownerId: string | null
  tenantId: string | null
  status: SupportStatus
  /** A workflow still runs their only open chat. */
  automated: boolean
  takenOver: boolean
  assigneeId: string | null
  assigneeName: string | null
  assigneeRole: string | null
  unread: number
  channels: SupportChannel[]
  lastAt: string
  lastChannel: SupportChannel
  preview: { text: string; from: 'them' | 'team' | 'note' | 'system' | null; authorId: string | null } | null
}

export interface InboxListResponse {
  people: InboxPerson[]
  counts: InboxCounts
  nextCursor: string | null
}

/** Why a channel can't take a reply. Team WhatsApp blocks keep their own names. */
export type ReplyRefusal = 'no_owner' | 'no_email' | 'no_phone' | 'no_number' | 'no_consent' | 'opted_out' | 'suppressed'

export interface ChannelState {
  channel: SupportChannel
  reachable: boolean
  refusal: ReplyRefusal | null
  /** whatsapp: the number replies leave from (the one they last wrote to) and its 24-hour window. */
  number: WaNumber | null
  windowOpen: boolean
  windowExpiresAt: string | null
  /** whatsapp: they agreed to marketing, so marketing templates may go out. */
  marketing: boolean
}

export interface PersonDetail {
  key: string
  id: string
  name: string | null
  store: string | null
  phone: string | null
  email: string | null
  ownerId: string | null
  tenantId: string | null
  status: SupportStatus
  automated: boolean
  assigneeId: string | null
  assigneeName: string | null
  assigneeRole: string | null
  unread: number
  /** Every conversation of theirs, newest first: status and assignment changes go to the open ones and the latest of each kind. */
  conversations: { id: string; kind: 'owner' | 'team'; status: SupportStatus; unread: number }[]
  /** Their latest owner conversation (Website, email and WhatsApp on the ecom number). */
  owner: OwnerConversation | null
  ownerConversationIds: string[]
  /** Their latest Team WhatsApp chat. */
  team: TeamWaConversation | null
  teamConversationIds: string[]
  contact: TeamWaContactPane | null
  /** The channels in the switch: those they wrote on or can be reached on. */
  channels: ChannelState[]
  /** Where a reply goes from "All": the channel of their last message, when it can go out. */
  replyChannel: SupportChannel | null
}

/** The Team WhatsApp channel of a lead whose agreement isn't on file: it opens once a member confirms they agreed. Opt-outs and the do-not-contact list stay closed. */
export const asksConsent = (p: Pick<PersonDetail, 'team' | 'channels'>): ChannelState | null =>
  (p.team && p.channels.find(c => c.channel === 'whatsapp' && c.number === 'team' && c.refusal === 'no_consent')) || null

export interface PersonMessage {
  id: string
  at: string
  channel: SupportChannel
  number: WaNumber | null
  owner?: OwnerMessage
  team?: TeamWaMessage
}

export interface PersonResponse {
  person: PersonDetail
}

export interface TimelineResponse {
  messages: PersonMessage[]
  hasMore: boolean
  nextCursor: string | null
}

export interface ReplyResponse {
  message: PersonMessage
  person: PersonDetail
}

/** A person to start a conversation with (New conversation). */
export interface StartTarget {
  kind: 'owner' | 'lead'
  id: string
  name: string | null
  store: string | null
  phone: string | null
  email: string | null
  /** Their conversation, when they have one: opening it beats starting another. */
  existingId: string | null
  /** whatsapp: the number it would leave from, why it can't, and whether marketing templates may go. */
  whatsapp: { number: WaNumber; refusal: ReplyRefusal | null; marketing: boolean } | null
}

export interface StartSearchResponse {
  targets: StartTarget[]
}

export interface StartResponse {
  id: string
}
