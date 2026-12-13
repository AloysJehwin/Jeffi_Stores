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
}

export interface TeamAttachment {
  url: string
  name: string
  type: string
  size: number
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
  | { type: 'reaction'; channelId: string; messageId: string; reactions: Record<string, string[]> }
  | { type: 'read'; channelId: string; adminId: string; at: string }
  | { type: 'channel'; channelId: string }
  | { type: 'presence'; adminId: string; online: boolean; at: string }
  | { type: 'meeting'; meetingId: string; action: 'created' | 'updated' | 'cancelled' }

export type TeamFrame = TeamEvent & { kind: 'team' }

export class TeamHubError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}
