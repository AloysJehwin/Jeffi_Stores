// Incidents: one problem that many owners report, worked on in Support until it is fixed and they are told.
// Shapes shared by the API, the controller's Incidents tab and the owner's portal. Client-safe.
import type { SupportChannel } from '../types'
import { TEAM_WA_BASE } from '../../team-whatsapp/types'

export const INCIDENTS_BASE = '/api/admin/ecom/support/incidents'

export const INCIDENT_STATUSES = ['new', 'investigating', 'fixing', 'fixed', 'closed'] as const
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number]
/** Still being worked on: counted as open. */
export const OPEN_STATUSES: readonly IncidentStatus[] = ['new', 'investigating', 'fixing']

export const INCIDENT_SEVERITIES = ['critical', 'major', 'minor'] as const
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number]

/** What is affected, for filters and the owner's view. */
export const INCIDENT_AREAS = ['storefront', 'checkout', 'payments', 'orders', 'admin', 'messages', 'domains', 'billing', 'other'] as const
export type IncidentArea = (typeof INCIDENT_AREAS)[number]

/** The fields a member changes on an incident. */
export type IncidentPatchKey = 'title' | 'area' | 'detail' | 'severity' | 'status' | 'ownerId'

export const EVENT_KINDS = ['opened', 'status', 'severity', 'owner', 'edit', 'note', 'report', 'unreport', 'file', 'notify', 'owner_note'] as const
export type IncidentEventKind = (typeof EVENT_KINDS)[number]

/** The conversation a report came from: an owner conversation or a Team WhatsApp chat. */
export type ReportSource = 'owner' | 'team'
/** How telling a reporter went: sent (or captured outside production), failed on the way, or refused before sending. */
export type NotifyState = 'sending' | 'sent' | 'failed' | 'refused'

export const MAX_TITLE = 200
export const MAX_DETAIL = 500
export const MAX_NOTE = 4000
export const MAX_EXCERPT = 1000

/** How a file is shown: a picture, a video, a voice note or other sound, or a document to open. */
export type MediaKind = 'image' | 'video' | 'audio' | 'document'

const MB = 1024 * 1024
// The types a file on an incident may have. No SVG or HTML: they could run in the page.
export const MEDIA_TYPES: Record<MediaKind, readonly string[]> = {
  image: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
  video: ['video/mp4', 'video/webm', 'video/quicktime'],
  audio: ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/opus', 'audio/wav', 'audio/x-wav', 'audio/webm'],
  document: [
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/json',
    'application/zip',
    'application/x-zip-compressed',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
}
/** The most one file of each kind may weigh. A video goes up to what one upload through the app can carry (25 MB). */
export const MEDIA_MAX_BYTES: Record<MediaKind, number> = { image: 10 * MB, video: 25 * MB, audio: 16 * MB, document: 10 * MB }
export const FILE_ACCEPT = Object.values(MEDIA_TYPES).flat().join(',')
/** Files one owner may add to one incident from the portal. */
export const MAX_OWNER_FILES = 20
/** Files a report carries at most. */
export const MAX_MEDIA = 6

/** The kind of a type the incident tool takes or plays; null for any other (shown as a file to open). */
export function mediaKind(mime: string | null | undefined): MediaKind | null {
  const m = (mime ?? '').split(';')[0].trim().toLowerCase()
  return (Object.keys(MEDIA_TYPES) as MediaKind[]).find(k => MEDIA_TYPES[k].includes(m)) ?? null
}

export interface Incident {
  id: string
  /** #12 in lists and in what reporters read. */
  number: number
  title: string
  area: IncidentArea
  detail: string | null
  severity: IncidentSeverity
  status: IncidentStatus
  /** controller_users.id of who works on it. */
  ownerId: string | null
  ownerName: string | null
  reports: number
  /** Reports not yet told it is fixed. */
  untold: number
  firstReportedAt: string
  answeredAt: string | null
  fixedAt: string | null
  closedAt: string | null
  notifiedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface IncidentReport {
  id: string
  source: ReportSource
  /** Any conversation id opens the person in the inbox (?c=). */
  conversationId: string
  /** Who the fix notice counts as one person: o:<owner the report names>, p:<number>, e:<address> or c:<conversation>. */
  reporter: string
  /** Only an owner the conversation itself names (see reportOwner), never a number found in a store's details. */
  ownerId: string | null
  tenantId: string | null
  name: string | null
  store: string | null
  channel: SupportChannel
  excerpt: string | null
  /** What they sent with it: pictures, videos, voice notes, documents. */
  media: ReportMedia[]
  reportedAt: string
  notify: { state: NotifyState; error: string | null; at: string } | null
}

/**
 * A file a reporter sent in their conversation. Team WhatsApp files open through the inbox's media link
 * (teamMediaUrl), never copied; Help chat and email attachments keep only their name.
 */
export interface ReportMedia {
  kind: MediaKind
  mime: string | null
  name: string | null
  size: number | null
  source: ReportSource
  conversationId: string
  /** The Team WhatsApp message holding it; null when only its name was kept. */
  messageId: string | null
}

export const teamMediaUrl = (m: ReportMedia): string | null =>
  m.source === 'team' && m.messageId ? `${TEAM_WA_BASE}/conversations/${m.conversationId}/messages/${m.messageId}/media` : null

export interface IncidentFile {
  name: string
  mime: string
  size: number
}

export interface IncidentEvent {
  id: string
  kind: IncidentEventKind
  body: string | null
  from: string | null
  to: string | null
  file: IncidentFile | null
  actorName: string | null
  /** An owner added it from the portal. */
  byOwner: boolean
  at: string
}

/** The cards over the list: open now; median minutes to answer and to fix over the last 30 days (null: none yet). */
export interface IncidentCards {
  open: number
  critical: number
  answerMinutes: number | null
  fixMinutes: number | null
}

export interface IncidentListResponse {
  incidents: Incident[]
  counts: Partial<Record<IncidentStatus | 'open' | 'all', number>>
  cards: IncidentCards
  nextCursor: string | null
}

export interface IncidentDetailResponse {
  incident: Incident
  reports: IncidentReport[]
  events: IncidentEvent[]
}

/** What someone wrote: the report their conversation would add. */
export interface SaidItem {
  source: ReportSource
  conversationId: string
  name: string | null
  store: string | null
  channel: SupportChannel
  text: string
  at: string
}

/** Several people wrote about the same thing lately and none of it is in an incident yet. */
export interface IncidentSuggestion {
  key: string
  /** The words they share, for the title. */
  words: string[]
  people: number
  items: SaidItem[]
}

export interface SuggestionsResponse {
  suggestions: IncidentSuggestion[]
  /** With ?c=: the open incidents closest to what that person last wrote, best first. */
  matches: Incident[]
  said: SaidItem | null
  /** With ?c=: what that person sent lately besides words, newest first. */
  media: ReportMedia[]
}

/** Who a fix notice would reach and how: free text, the approved template after WhatsApp's 24 hours, or not at all. */
export interface NotifyTarget {
  conversationId: string
  name: string | null
  channel: SupportChannel | null
  via: 'text' | 'template' | null
  refusal: string | null
  reports: number
  told: boolean
}

export interface NotifyPreviewResponse {
  targets: NotifyTarget[]
}

export interface NotifyResponse {
  sent: number
  failed: number
  refused: number
  detail: IncidentDetailResponse | null
}

/** One report of the signed-in owner, as the portal shows it: never notes, files or who on the team works on it. */
export interface OwnerIncident {
  id: string
  number: number
  title: string
  area: IncidentArea
  status: IncidentStatus
  reportedAt: string
  fixedAt: string | null
  excerpt: string | null
  /** What the owner added from the portal: words, or one of their files (opened through OWNER_FILES_URL). */
  additions: { id: string; body: string | null; at: string; file: IncidentFile | null }[]
}

/** The owner's own files on their reports: POST ?incident= adds one (multipart file), GET ?incident=&event= opens one. */
export const OWNER_FILES_URL = '/api/ecom/support/incidents/files'

export interface OwnerIncidentsResponse {
  incidents: OwnerIncident[]
}

export const isOpen = (s: IncidentStatus) => OPEN_STATUSES.includes(s)
