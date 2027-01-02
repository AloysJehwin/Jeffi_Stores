// "Text on WhatsApp" on a record: what GET /api/admin/support/text/<kind>/<id> answers. Always the number the admin
// sends from (Settings > Numbers), in a Support chat; never the store's own linked number (the WhatsApp page).

export const TEXT_KINDS = ['order', 'invoice', 'quotation', 'purchase_order', 'rfq', 'customer', 'supplier'] as const
export type TextKind = (typeof TEXT_KINDS)[number]

/** The read scope of the record itself, on top of the chat's (customers). */
export const TEXT_SCOPE: Record<TextKind, string> = {
  order: 'orders:read',
  invoice: 'invoices:read',
  quotation: 'quotations:read',
  purchase_order: 'inventory:read',
  rfq: 'business_rfqs:read',
  customer: 'customers:read',
  supplier: 'inventory:read',
}

/** ready, or why nobody can be texted from here (the UI explains and links to the fix). */
export type TextState = 'ready' | 'no_number' | 'off' | 'no_phone' | 'marketplace'

export interface PhoneChatInfo {
  state: TextState
  setupHref: string | null
  /** Staff-only: who the chat goes to. */
  customer: { name: string | null; phone: string | null }
  chat: { id: string; href: string; windowOpen: boolean; expiresAt: string | null } | null
  /** The templates that fit this record, in the order they are offered, and the one picked first. */
  templates: readonly string[]
  template: { slug: string; approved: boolean; body: string } | null
}

export interface RecordChatInfo extends PhoneChatInfo {
  kind: TextKind
  /** number: what the person knows the record by; null for a customer or supplier. */
  record: { number: string | null; total: number | null; itemCount: number; items: Array<{ name: string; qty: number }>; link: string | null }
}

/** {{1}} name, {{2}} what it is about, for anyone and anything. */
export const ANY_TEMPLATES = ['chat/start', 'chat/followup'] as const

/** The record's own template ({{1}} name, {{2}} number, {{3}} total) before the general ones. */
export const TEXT_TEMPLATES: Record<TextKind, readonly string[]> = {
  order: ['chat/order', ...ANY_TEMPLATES],
  invoice: ['chat/invoice', ...ANY_TEMPLATES],
  quotation: ['chat/quotation', ...ANY_TEMPLATES],
  purchase_order: ['chat/purchase_order', ...ANY_TEMPLATES],
  rfq: ANY_TEMPLATES,
  customer: ANY_TEMPLATES,
  supplier: ['chat/supplier', ...ANY_TEMPLATES],
}
