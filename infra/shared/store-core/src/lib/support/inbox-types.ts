// Client-safe types for the WhatsApp business inbox (infra/docs/WHATSAPP_INBOX.md): the chat's operations panel, what the
// AI read from each message, internal notes, templates and the Settings > WhatsApp connection. Shared by the API
// routes and the admin UI.
import type { AskedPrice } from '@/lib/catalog/asked-price'

export type InboxIntent = 'product_enquiry' | 'quote_request' | 'order_status' | 'payment_proof' | 'complaint' | 'greeting' | 'other'

export const INBOX_INTENT_LABEL: Record<InboxIntent, string> = {
  product_enquiry: 'Product enquiry',
  quote_request: 'Quote request',
  order_status: 'Order status',
  payment_proof: 'Payment proof',
  complaint: 'Complaint',
  greeting: 'Greeting',
  other: 'Other',
}

/** A catalog product (or variant) the AI matched. Price and stock come from the catalog, never from the model. */
export interface CatalogMatch {
  productId: string
  variantId: string | null
  /** Product name, with the variant's name when it is one. */
  name: string
  sku: string | null
  /** The catalog's selling price of one piece, in the store's currency. */
  price: number
  /** What the shop asks, where the search says it: a whole pack's price where only packs are sold. */
  asked?: AskedPrice
  mrp: number | null
  stockStatus: string
  stockQty: number | null
  unit: string | null
  imageUrl: string | null
  /** Storefront link. */
  url: string | null
  /** 0..1, how well it fits what was asked. */
  score: number
  /** Of an item of the WhatsApp catalog: how many of the unit it is sold in the item stands for (a pack sold from five up: 5); else 1. */
  each?: number
}

/** One thing the customer asked for, as they wrote it and normalised. */
export interface ExtractedItem {
  text: string
  name: string
  qty: number | null
  unit: string | null
  /** e.g. { weight: '110 g', size: '13 mm' } */
  specs: Record<string, string>
  matches: CatalogMatch[]
}

/** A payment screenshot read by the AI; matching an open UPI intent is a suggestion staff confirm. */
export interface PaymentReading {
  utr: string | null
  amount: number | null
  payer: string | null
  paidAt: string | null
  app: string | null
  intent: { id: string; orderId: string | null; orderNumber: string | null; amount: number; status: string } | null
}

export type InsightStatus = 'pending' | 'ready' | 'failed' | 'sent' | 'dismissed' | 'auto'

export interface AiInsight {
  id: string
  sessionId: string
  messageId: string | null
  /** message: one customer message; followup: a quotation waiting for an answer; summary: the chat summary. */
  kind: 'message' | 'followup' | 'summary'
  intent: InboxIntent | null
  confidence: number | null
  lang: string | null
  /** A voice note's words. */
  transcript: string | null
  /** What the AI read in an image (product photo, handwritten list, payment screenshot). */
  imageText: string | null
  items: ExtractedItem[]
  payment: PaymentReading | null
  /** Suggested reply in the customer's language, grounded in the catalog. */
  reply: string | null
  replyProducts: CatalogMatch[]
  /** What the card is about (a quotation for a follow-up, an order for an acceptance). */
  entity: { type: string; id: string } | null
  status: InsightStatus
  error: string | null
  createdAt: string
}

export interface SupportNote {
  id: string
  sessionId: string
  adminId: string | null
  adminName: string | null
  body: string
  createdAt: string
}

export interface OpsOrder {
  id: string
  number: string
  status: string
  paymentStatus: string | null
  total: number
  /** Still to pay (₹). */
  due: number
  placedAt: string
  items: string | null
  invoiceNumber: string | null
}

export interface OpsQuotation {
  id: string
  number: string
  status: string
  total: number
  date: string
  customerResponse: 'accepted' | 'rejected' | string | null
  convertedOrderId: string | null
  /** The customer-facing link (view token). */
  viewUrl: string | null
}

export interface OpsPayment {
  id: string
  orderId: string | null
  orderNumber: string | null
  amount: number
  method: string | null
  status: string
  at: string
  reference: string | null
}

export interface OpsContext {
  customer: {
    id: string | null
    name: string
    phone: string | null
    email: string | null
    business: boolean
    gstin: string | null
    since: string | null
  } | null
  /** account: the chat belongs to a signed-in customer; phone: matched on the WhatsApp number; null: nobody yet. */
  matchedBy: 'account' | 'phone' | null
  orders: OpsOrder[]
  quotations: OpsQuotation[]
  payments: OpsPayment[]
  dues: { total: number; orders: number }
  window: { open: boolean; expiresAt: string | null }
  provider: 'twilio' | 'aws' | 'meta' | null
  /** What the store can send from here. */
  capabilities: { paymentLink: boolean; upiQr: boolean; documentTemplates: boolean }
  summary: { text: string; at: string } | null
}

export interface TemplateOption {
  slug: string
  name: string
  /** With {{n}} placeholders, in order. */
  body: string
  variables: string[]
  category: 'UTILITY' | 'MARKETING' | 'AUTHENTICATION' | string
  header: 'document' | 'image' | null
  approved: boolean
}

export interface InboxSettings {
  /** The AI reads WhatsApp messages and suggests replies (store-wide switch; each chat has its own too). */
  aiEnabled: boolean
  /** Store-wide default timer: new chats let the AI answer when nobody replies within `autoReplyAfterMinutes`. Off by
   *  default; staff can also set a timer on any chat. */
  autoReply: boolean
  autoReplyAfterMinutes: number
  /** Minimum confidence (0.5–0.99) for an automatic answer. */
  threshold: number
  /** IST business hours the auto-reply works in; null = any time. days: 0 = Sunday. */
  hours: { days: number[]; start: string; end: string } | null
  /** Suggest a follow-up on a quotation unanswered this many hours (0 = off). */
  followUpHours: number
  /** Sent to a new contact's first message, or after `greeting.idleDays` without messages (WhatsApp Business greeting). */
  greeting?: { enabled: boolean; text: string; idleDays: number }
  /** Sent outside `hours` (needs hours set), at most once per chat every `away.cooldownHours`. */
  away?: { enabled: boolean; text: string; cooldownHours: number }
}

export const DEFAULT_INBOX_SETTINGS: InboxSettings = {
  aiEnabled: true,
  autoReply: false,
  autoReplyAfterMinutes: 10,
  threshold: 0.85,
  hours: { days: [1, 2, 3, 4, 5, 6], start: '09:00', end: '20:00' },
  followUpHours: 48,
  greeting: { enabled: false, text: '', idleDays: 14 },
  away: { enabled: false, text: '', cooldownHours: 12 },
}

/** A team quick reply: typed as /shortcut in the composer. */
export interface WaQuickReply {
  id: string
  shortcut: string
  body: string
  createdBy: string | null
  updatedAt: string
}

/** Settings > WhatsApp. */
export interface WhatsAppConnection {
  /** The platform's Meta app is set up (env); false shows "not configured yet". */
  configured: boolean
  /** Env keys still missing (shown to the platform only). */
  missing: string[]
  appId: string | null
  configId: string | null
  graphVersion: string
  connected: null | {
    number: string
    verifiedName: string | null
    phoneNumberId: string
    wabaId: string
    mode: 'coexistence' | 'cloud'
    quality: string | null
    status: string | null
    connectedAt: string
    templates: { approved: number; pending: number; rejected: number }
    sync: { contacts: string | null; history: string | null }
    /** The WhatsApp Business profile photo (Meta CDN) and about line, when Meta returned them. */
    profilePictureUrl: string | null
    about: string | null
    /** The business token's state: Meta's 60-day system-user token, renewed by connecting again. */
    token: { expiresAt: string | null; needsReconnect: boolean; expiringSoon: boolean; reason: string | null }
  }
  /** The store already sends from a Twilio/AWS number Jeffi assigned. */
  otherProvider: null | { provider: 'twilio' | 'aws'; number: string }
  /** The viewer may connect / disconnect (owner with settings:write). */
  canManage: boolean
}

/** WhatsApp page chat list filters. */
export type WaChatFilter = 'all' | 'unread' | 'mine' | 'unassigned' | 'archived'

/** GET /api/admin/whatsapp/chats */
export interface WaChatList {
  chats: import('./types').SupportSession[]
  counts: Record<WaChatFilter, number>
  /** Every label used in the store's chats, for the filter chips. */
  labels: string[]
  nextCursor: string | null
}
