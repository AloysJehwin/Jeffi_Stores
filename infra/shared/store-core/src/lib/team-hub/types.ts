export type ChannelKind = 'dm' | 'group'

export interface TeamMessage {
  id: string
  channelId: string
  authorId: string | null
  authorName: string
  body: string
  threadRootId: string | null
  mentions: string[]
  attachments: TeamAttachment[]
  reactions: Record<string, string[]>
  editedAt: string | null
  deletedAt: string | null
  createdAt: string
  replyCount?: number
  /** Shared records: references only, never their data. Cards are resolved per viewer. */
  records: RecordRef[]
  forwarded: { authorName: string } | null
  pinnedAt: string | null
  pinnedBy: string | null
}

export type AttachmentKind = 'image' | 'video' | 'audio' | 'voice' | 'file'

/** Stored with its private bucket key; `url` is a short-lived signed link added when read. */
export interface TeamAttachment {
  key: string
  url: string
  name: string
  type: string
  size: number
  kind: AttachmentKind
  /** Seconds, for audio, voice notes and video. */
  duration?: number | null
  width?: number | null
  height?: number | null
}

/** What a client sends when posting: the key from the upload plus what only the browser knows. */
export interface AttachmentInput {
  key: string
  name: string
  duration?: number | null
  width?: number | null
  height?: number | null
  voice?: boolean
}

export type RecordKind =
  | 'order'
  | 'invoice'
  | 'quotation'
  | 'cash_sale'
  | 'product'
  | 'variant'
  | 'customer'
  | 'purchase_order'
  | 'supplier'
  | 'return'
  | 'replacement'
  | 'shipment'
  | 'task'
  | 'pickup'
  | 'rfq'
  | 'enquiry'
  | 'coupon'
  | 'review'
  | 'subscription'
  | 'brand'
  | 'category'

export interface RecordRef {
  kind: RecordKind
  id: string
}

/** A shared record as one viewer may see it. `denied` and `missing` carry no data. */
export interface RecordCard extends RecordRef {
  access: 'ok' | 'denied' | 'missing'
  title?: string
  subtitle?: string | null
  amount?: number | null
  status?: string | null
  date?: string | null
  image?: string | null
  price?: number | null
  /** The options of the product cost differently: `price` is the lowest. */
  from?: boolean
  stock?: number | null
  /** Admin path such as /admin/orders/<id>/view; the client maps it with ap(). */
  href?: string | null
}

export interface RecordHit extends RecordRef {
  title: string
  subtitle: string | null
}

/** One page of the share popup's list for a kind, under that list page's own filters. */
export interface RecordBrowsePage {
  rows: RecordCard[]
  hasMore: boolean
  /** Matching rows, counted up to a cap (page 1 only; later pages repeat page 1's). */
  count: number
  capped: boolean
}

export interface TeamTask {
  id: string
  /** Issue key in the task tracker (OPS-42). */
  key?: string | null
  channelId: string
  messageId: string | null
  title: string
  notes: string | null
  assigneeId: string
  assigneeName: string
  createdBy: string | null
  createdByName: string | null
  dueAt: string | null
  status: 'open' | 'done'
  record: RecordRef | null
  completedAt: string | null
  createdAt: string
}

/** Who is asking, for record scope checks. */
export interface TeamViewer {
  id: string
  role: string
  scopes: string[]
}

export interface TeamChannel {
  id: string
  kind: ChannelKind
  name: string
  topic: string | null
  createdBy: string | null
  lastMessageAt: string | null
  unread: number
  muted: boolean
  role: 'owner' | 'member'
  members: { adminId: string; name: string }[]
  lastMessage: { body: string; authorName: string; createdAt: string } | null
}

export interface TeamMember {
  adminId: string
  name: string
  email: string
  role: string
  online: boolean
  lastSeenAt: string | null
}

export interface TeamMeeting {
  id: string
  channelId: string | null
  title: string
  description: string | null
  startsAt: string
  endsAt: string
  timezone: string
  createdBy: string | null
  organiserName: string | null
  meetUrl: string | null
  htmlLink: string | null
  status: 'scheduled' | 'cancelled'
  synced: boolean
  attendees: { adminId: string | null; email: string; response: string }[]
}

/** What goes over pub/sub and, wrapped as { kind: 'team', ... }, over the admin events stream. */
export type TeamEvent =
  | { type: 'message'; channelId: string; message: TeamMessage }
  | { type: 'message_edited'; channelId: string; message: TeamMessage }
  | { type: 'message_deleted'; channelId: string; messageId: string }
  /** A chat's content deleted: everyone's, or one member's own. */
  | { type: 'cleared'; channelId: string; authorId: string | null }
  | { type: 'reaction'; channelId: string; messageId: string; reactions: Record<string, string[]> }
  | { type: 'read'; channelId: string; adminId: string; at: string }
  | { type: 'channel'; channelId: string }
  | { type: 'presence'; adminId: string; online: boolean; at: string }
  | { type: 'meeting'; meetingId: string; action: 'created' | 'updated' | 'cancelled' }
  | { type: 'pin'; channelId: string; messageId: string; pinnedAt: string | null; pinnedBy: string | null }
  | { type: 'task'; channelId: string; taskId: string; action: 'created' | 'updated' }

export type TeamFrame = TeamEvent & { kind: 'team' }

export class TeamHubError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}
