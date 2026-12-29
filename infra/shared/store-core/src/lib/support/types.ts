// Client-safe support chat types, shared by the web widget, the admin inbox, the API routes and the
// mobile app's API layer (which mirrors them).

import type { AiInsight, SupportNote } from './inbox-types'
import { LOCALE_INFO, isLocale } from '@jeffi/i18n'

export type SupportSender = 'customer' | 'admin' | 'ai' | 'bot' | 'system'
export type SupportChannel = 'web' | 'app' | 'whatsapp' | 'email'
export type SupportHandler = 'ai' | 'human'
export type MessageStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed'
export type AttachmentKind = 'image' | 'video' | 'audio' | 'pdf' | 'doc' | 'other'

/** Customer is "in the chat" while their client heartbeats within this window. */
export const PRESENCE_TTL_MS = 45_000
export const HEARTBEAT_MS = 20_000
/** WhatsApp free-form replies are allowed for 24h after the customer's last message. */
export const WA_WINDOW_MS = 24 * 60 * 60 * 1000

export interface SupportAttachment {
  id: string
  kind: AttachmentKind
  mime: string
  name: string
  size: number
  width: number | null
  height: number | null
  duration: number | null
  /** Same-origin route that checks access and redirects to a short-lived signed URL. */
  url: string
  thumbUrl: string | null
  /** A voice note's words (WhatsApp inbox AI). */
  transcript?: string | null
}

export interface ConfirmPayload {
  type: 'confirm'
  actionId: string
  title: string
  detail?: string
  confirmLabel?: string
  status: 'pending' | 'confirmed' | 'declined' | 'done' | 'failed' | 'expired'
  resultText?: string
}

export interface OrderCardPayload {
  type: 'orders'
  orders: Array<{
    id: string
    number: string
    status: string
    paymentStatus?: string | null
    total: number
    placedAt: string
    items?: string | null
    tracking?: string | null
  }>
}

export interface ChipsPayload {
  type: 'chips'
  chips: Array<{ label: string; text: string }>
}

export interface LinkPayload {
  type: 'links'
  links: Array<{ label: string; href: string }>
}

/** A shared location (WhatsApp). */
export interface LocationPayload {
  type: 'location'
  lat: number
  lng: number
  name?: string | null
  address?: string | null
}

/** Shared contact cards (WhatsApp). */
export interface ContactsPayload {
  type: 'contacts'
  contacts: Array<{ name: string; phones: string[] }>
}

/** One line of a WhatsApp cart; productId/variantId/name/imageUrl are filled when the retailer id matches our SKU. */
export interface CartItem {
  retailerId: string
  quantity: number
  /** Per unit, as the customer's catalog showed it. */
  price: number | null
  currency: string | null
  productId: string | null
  variantId: string | null
  name: string | null
  sku: string | null
  imageUrl: string | null
  /** How many of the unit it is sold in one item stands for (CatalogMatch); 1 when not set. */
  each?: number
}

/** A cart the customer sent from the store's WhatsApp catalog (order message). */
export interface CartPayload {
  type: 'cart'
  catalogId: string | null
  /** What they wrote with the cart. */
  note: string | null
  items: CartItem[]
  total: number | null
  currency: string | null
}

/** A catalog product the customer asked about ("Message business" on a product). */
export interface ProductRefPayload {
  type: 'product_ref'
  catalogId: string | null
  retailerId: string
  productId: string | null
  variantId: string | null
  name: string | null
  imageUrl: string | null
  price: number | null
  url: string | null
}

export type SupportPayload = ConfirmPayload | OrderCardPayload | ChipsPayload | LinkPayload | LocationPayload | ContactsPayload | CartPayload | ProductRefPayload

/** The message a reply quotes, short enough for the quote bar. */
export interface QuotedMessage {
  id: string
  sender: SupportSender
  senderName: string | null
  text: string
  /** The quoted message's first attachment kind, for the quote's icon. */
  kind: AttachmentKind | null
}

export interface SupportMessage {
  id: string
  sessionId: string
  sender: SupportSender
  senderName: string | null
  /** In the viewer's language when a translation exists. */
  text: string
  /** The words as written, when `text` is a translation. */
  original: { text: string; lang: string } | null
  lang: string | null
  /** WhatsApp inbox: the cached translation into the agent's language, when one exists (`text` stays as written). */
  translation?: { text: string; lang: string } | null
  at: string
  status: MessageStatus
  channel: SupportChannel
  payloads: SupportPayload[]
  attachments: SupportAttachment[]
  clientId: string | null
  error?: string | null
  /** WhatsApp inbox: phone = sent from the WhatsApp Business app, history = imported chat, auto = the AI's auto-reply. */
  origin?: 'phone' | 'history' | 'auto' | null
  /** The message this one replies to (WhatsApp quote). */
  replyTo?: QuotedMessage | null
  /** WhatsApp reactions: the customer's and the business's emoji. */
  reactions?: { customer?: string; business?: string }
  /** WhatsApp: the customer edited it (`text` is the new wording) / deleted it for everyone (`text` is empty). */
  editedAt?: string | null
  deletedAt?: string | null
}

/** A message that matched a search: in one chat, or across chats on the list. */
export interface MessageHit {
  messageId: string
  sessionId: string
  sender: SupportSender
  /** A short stretch of the text around the match. */
  snippet: string
  at: string
}

/** The info pane's Media / Docs / Links tabs: one attachment, or one link found in a message. */
export interface WaMediaItem {
  messageId: string
  at: string
  sender: SupportSender
  attachment: SupportAttachment | null
  link: string | null
  /** The message's text (a link's surrounding words, a file's caption). */
  text: string
}

export interface SupportSession {
  id: string
  ticket: string | null
  status: 'open' | 'closed'
  channel: SupportChannel
  handler: SupportHandler
  createdAt: string
  closedAt: string | null
  lastMessageAt: string | null
  customer: { id: string | null; name: string; email: string | null; phone: string | null }
  adminName: string | null
  assignedAdminId: string | null
  customerLang: string | null
  customerLastSeenAt: string | null
  adminLastSeenAt: string | null
  handoffReason: string | null
  handoffSummary: string | null
  handoffAt: string | null
  waWindowExpiresAt: string | null
  /** The WhatsApp provider the chat came in on; meta = the store's own connected number. */
  waProvider?: 'twilio' | 'aws' | 'meta' | null
  /** WhatsApp page list state. */
  pinnedAt?: string | null
  archivedAt?: string | null
  labels?: string[]
  /** The AI reads and suggests in this chat (the store's switch must be on too). */
  aiEnabled?: boolean
  /** Staff let the AI answer when nobody replies within `minutes` (until `until`, or until cancelled); `dueAt` = the
   *  pending AI answer to the latest customer message. */
  aiTimer?: { minutes: number; until: string | null; dueAt: string | null } | null
  /** A staff reminder on the chat (the bell notifies when it is due). */
  reminder?: { at: string; note: string | null; adminId: string | null } | null
  unread: number
  /** Customer replies waiting for an admin's approval. */
  approvals?: number
  lastMessage?: { sender: SupportSender; text: string; at: string } | null
  /** WhatsApp page: staff marked the chat unread (cleared when it is opened). */
  markedUnread?: boolean
  /** WhatsApp page: the contact is blocked on the store's number. */
  blocked?: boolean
  /** WhatsApp page list search: the newest message that matched `q`, when the match was in the messages. */
  searchHit?: MessageHit | null
}

export type SupportEvent =
  | { kind: 'message'; sessionId: string; message: SupportMessage; translations?: Record<string, string> }
  | { kind: 'translation'; sessionId: string; id: string; translations: Record<string, string> }
  | { kind: 'message_update'; sessionId: string; id: string; status?: MessageStatus; deliveredAt?: string | null; readAt?: string | null; payloads?: SupportPayload[]; error?: string | null; reactions?: { customer?: string; business?: string }; text?: string; editedAt?: string | null; deletedAt?: string | null }
  | { kind: 'receipts'; sessionId: string; side: 'customer' | 'admin'; state: 'delivered' | 'read'; upTo: string; at: string }
  | { kind: 'typing'; sessionId: string; who: 'customer' | 'admin' | 'ai'; name?: string | null; on: boolean }
  | { kind: 'presence'; sessionId: string; side: 'customer' | 'admin'; lastSeenAt: string; active: boolean }
  | { kind: 'session'; sessionId: string; session: Partial<SupportSession> & { id: string } }
  | { kind: 'note'; sessionId: string; note: SupportNote }
  | { kind: 'insight'; sessionId: string; insight: AiInsight }

export function isActive(lastSeenAt: string | null | undefined, now = Date.now()): boolean {
  return !!lastSeenAt && now - new Date(lastSeenAt).getTime() < PRESENCE_TTL_MS
}

/** `chat` after a live message: a customer's WhatsApp message keeps the reply window open 24h from
 *  then. No session event says so. Same object when nothing changes. */
export function withLiveWindow<T extends { waWindowExpiresAt: string | null }>(chat: T, m: { sender: SupportSender; channel: SupportChannel; at: string }): T {
  if (m.sender !== 'customer' || m.channel !== 'whatsapp') return chat
  const until = new Date(m.at).getTime() + WA_WINDOW_MS
  if (chat.waWindowExpiresAt && new Date(chat.waWindowExpiresAt).getTime() >= until) return chat
  return { ...chat, waWindowExpiresAt: new Date(until).toISOString() }
}

// The chat languages: every shop language (Arabic and Urdu read right to left) and India's other big ones. A chat
// language is one to pick; telling it from a message is translate.ts's, which keeps the ones from abroad to stores abroad.
export const SUPPORT_LANGUAGES: Array<{ code: string; label: string; native: string }> = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { code: 'ta', label: 'Tamil', native: 'தமிழ்' },
  { code: 'te', label: 'Telugu', native: 'తెలుగు' },
  { code: 'kn', label: 'Kannada', native: 'ಕನ್ನಡ' },
  { code: 'ml', label: 'Malayalam', native: 'മലയാളം' },
  { code: 'mr', label: 'Marathi', native: 'मराठी' },
  { code: 'bn', label: 'Bengali', native: 'বাংলা' },
  { code: 'gu', label: 'Gujarati', native: 'ગુજરાતી' },
  { code: 'pa', label: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'ur', label: 'Urdu', native: 'اردو' },
  { code: 'or', label: 'Odia', native: 'ଓଡ଼ିଆ' },
  ...(['es', 'pt', 'fr', 'de', 'id', 'ar'] as const).map(code => ({ code, label: LOCALE_INFO[code].english, native: LOCALE_INFO[code].label })),
]

export const isSupportLanguage = (code: unknown): code is string =>
  typeof code === 'string' && SUPPORT_LANGUAGES.some(l => l.code === code)

/** The first of these that is a chat language: the choice remembered, then the page's, then the device's. */
export const firstSupportLanguage = (...codes: Array<string | null | undefined>): string | null => codes.find(isSupportLanguage) ?? null

export const languageLabel = (code: string | null | undefined) =>
  SUPPORT_LANGUAGES.find(l => l.code === code)?.label ?? (isLocale(code) ? LOCALE_INFO[code].english : code) ?? ''
