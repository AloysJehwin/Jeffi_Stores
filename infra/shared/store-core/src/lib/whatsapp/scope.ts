// Which chats live on the WhatsApp page: WhatsApp chats on the store's own Meta number. Support keeps the rest.
export const isMetaWaChat = (s: { channel?: string | null; wa_provider?: string | null }) => s.channel === 'whatsapp' && s.wa_provider === 'meta'

/** The number a chat answers from: a chat on the store's own WhatsApp uses the inbox number, any other its audience's. */
export const chatAudience = (s: { channel?: string | null; wa_provider?: string | null; wa_audience?: 'customer' | 'ecom' | null }): 'customer' | 'ecom' | 'inbox' =>
  isMetaWaChat(s) ? 'inbox' : s.wa_audience ?? 'customer'

export const waChatHref = (id: string) => `/admin/whatsapp?c=${id}`
