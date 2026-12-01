// Which chats live on the WhatsApp page: WhatsApp chats on the store's own Meta number. Support keeps the rest.
export const isMetaWaChat = (s: { channel?: string | null; wa_provider?: string | null }) => s.channel === 'whatsapp' && s.wa_provider === 'meta'

export const waChatHref = (id: string) => `/admin/whatsapp?c=${id}`
