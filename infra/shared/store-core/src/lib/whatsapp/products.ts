import 'server-only'
import { DriveError } from '@/lib/drive/files'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { getSessionRow, type SessionRow } from '@/lib/support/sessions'
import { postMessage, type AttachmentInput } from '@/lib/support/messages'
import { joinChat, type AgentRef } from '@/lib/support/admin'
import { askedText } from '@/lib/support/inbox/asked'
import { loadMatch } from '@/lib/support/inbox/catalog'
import { attachmentOf, storeChatFile } from '@/lib/support/inbox/files'
import { isWhatsAppChat, windowOf } from '@/lib/support/inbox/common'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import type { CatalogMatch } from '@/lib/support/inbox-types'
import type { SupportMessage } from '@/lib/support/types'

// The composer's "Products": each picked product goes as one message, its image with "<name> — <what the shop asks>" and
// the storefront link (on the store's own domain, tagged for the inbox) as the caption. Name and price are the catalog's.

export interface ProductPick {
  productId: string
  variantId?: string | null
}

export const MAX_PRODUCTS = 10
const UTM = { utm_source: 'whatsapp', utm_medium: 'chat', utm_campaign: 'inbox' }
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }

/** The product page with the inbox's UTM tags. */
export function productLink(url: string): string {
  const u = new URL(url)
  for (const [k, v] of Object.entries(UTM)) u.searchParams.set(k, v)
  return u.toString()
}

export const productCaption = (name: string, price: string, url: string | null) => `${name} — ${price}${url ? `\n${productLink(url)}` : ''}`

async function fetchImage(url: string): Promise<{ bytes: Buffer; mime: string } | null> {
  try {
    const abs = url.startsWith('/') ? `${await storeBaseUrlAsync()}${url}` : url
    if (!/^https?:\/\//i.test(abs)) return null
    const res = await fetch(abs, { signal: AbortSignal.timeout(8000), cache: 'no-store' })
    const mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (!res.ok || !mime.startsWith('image/')) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    return bytes.length && bytes.length <= 8 * 1024 * 1024 ? { bytes, mime } : null
  } catch {
    return null
  }
}

/** Sending as an agent takes the chat from the assistant, like replying does. */
export async function takeChat(session: SessionRow, agent: AgentRef): Promise<SessionRow> {
  if (session.handler === 'human' && session.assigned_admin_id) return session
  const joined = await joinChat(session, agent)
  return (await getSessionRow(session.id)) ?? joined
}

/** Send the picked products (window open only). One message per product, in the order given. */
export async function sendProductsToChat(session: SessionRow, items: ProductPick[], agent: AgentRef): Promise<SupportMessage[]> {
  if (isWhatsAppChat(session) && !windowOf(session).open) throw windowClosed()
  if (!items.length || items.length > MAX_PRODUCTS) throw new InboxError(`Pick between 1 and ${MAX_PRODUCTS} products.`, 400)
  const matches: CatalogMatch[] = []
  for (const it of items) {
    const m = await loadMatch(it.productId, it.variantId)
    if (!m) throw new InboxError('A product in this list is not available any more.', 404)
    matches.push(m)
  }
  const chat = await takeChat(session, agent)
  const sent: SupportMessage[] = []
  for (const m of matches) {
    const attachments: AttachmentInput[] = []
    const img = m.imageUrl ? await fetchImage(m.imageUrl) : null
    if (img) {
      const f = await storeChatFile(chat, agent.adminId, { ...img, name: `${m.sku || m.productId}.${EXT[img.mime] ?? 'jpg'}` }).catch(err => {
        if (!(err instanceof DriveError)) console.error('[wa-products] image not stored', err instanceof Error ? err.message : err)
        return null
      })
      if (f) attachments.push(attachmentOf(f))
    }
    // No image: the text alone, so WhatsApp shows the link's own preview.
    sent.push(await postMessage({ session: chat, sender: 'admin', adminId: agent.adminId, text: productCaption(m.name, await askedText(m, chat.customer_lang), m.url), attachments, entityType: 'product', entityId: m.productId }))
  }
  return sent
}
