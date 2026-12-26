// What GET /api/admin/whatsapp/order-chat/<orderId> answers (shared with the order page's "Text on WhatsApp").

/** ready, or why nobody can be texted from here (the UI explains and links to the fix). */
export type OrderChatState = 'ready' | 'no_number' | 'off' | 'no_phone' | 'marketplace'

export interface PhoneChatInfo {
  state: OrderChatState
  setupHref: string | null
  /** Staff-only: the number the chat goes to. */
  customer: { name: string | null; phone: string | null }
  chat: { id: string; href: string; windowOpen: boolean; expiresAt: string | null } | null
  template: { slug: string; approved: boolean; body: string } | null
}

export interface OrderChatInfo extends PhoneChatInfo {
  order: { id: string; number: string; total: number; status: string; itemCount: number; items: Array<{ name: string; qty: number }>; link: string | null }
}

/** The approved template that opens a conversation on the store's own number: {{1}} name, {{2}} what it is about. */
export const OPEN_TEMPLATE = 'chat/start'
