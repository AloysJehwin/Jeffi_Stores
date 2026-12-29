import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { offerHref } from '@/lib/catalog/product-offers-shared'
import { smsShortUrl } from '@/lib/messaging/short-links'
import type { SessionRow } from '@/lib/support/sessions'
import { postMessage } from '@/lib/support/messages'
import type { AgentRef } from '@/lib/support/admin'
import { isWhatsAppChat, windowOf } from '@/lib/support/inbox/common'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import type { SupportMessage } from '@/lib/support/types'
import { productLink, takeChat } from './products'

// The picker's "Links" tab: the store's live offers and its categories (the storefront's collections), each sent as one
// short link with the inbox's UTM tags.

export type ChatLinkKind = 'offer' | 'collection'

export interface ChatLink {
  kind: ChatLinkKind
  id: string
  title: string
  subtitle: string | null
}

const LIMIT = 40

/** Live offers (active, inside their window) and active categories, filtered by the search text. */
export async function listChatLinks(q = ''): Promise<ChatLink[]> {
  const like = `%${q.trim().slice(0, 100).replace(/[%_\\]/g, m => `\\${m}`)}%`
  const [offers, cats] = await Promise.all([
    queryMany<{ id: string; title: string; subtitle: string | null }>(
      `SELECT id::text, title, subtitle FROM product_offers
        WHERE is_active = true AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at >= now()) AND title ILIKE $1
        ORDER BY display_order, created_at LIMIT $2`,
      [like, LIMIT]
    ),
    queryMany<{ id: string; title: string }>(
      `SELECT id::text, name AS title FROM categories WHERE is_active = true AND is_draft = false AND name ILIKE $1 ORDER BY display_order, name LIMIT $2`,
      [like, LIMIT]
    ),
  ])
  return [
    ...offers.map(o => ({ kind: 'offer' as const, id: o.id, title: o.title, subtitle: o.subtitle })),
    ...cats.map(c => ({ kind: 'collection' as const, id: c.id, title: c.title, subtitle: null })),
  ]
}

async function destinationOf(kind: ChatLinkKind, id: string): Promise<{ title: string; path: string } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  if (kind === 'offer') {
    const o = await queryOne<{ title: string; slug: string }>(
      `SELECT title, slug FROM product_offers WHERE id = $1 AND is_active = true AND (starts_at IS NULL OR starts_at <= now()) AND (ends_at IS NULL OR ends_at >= now())`,
      [id]
    )
    return o ? { title: o.title, path: offerHref(o.slug) } : null
  }
  const c = await queryOne<{ name: string; slug: string }>(`SELECT name, slug FROM categories WHERE id = $1 AND is_active = true AND is_draft = false`, [id])
  return c ? { title: c.name, path: `/categories/${encodeURIComponent(c.slug)}` } : null
}

/** Send one offer or collection as a short link (window open only). */
export async function sendLinkToChat(session: SessionRow, input: { kind: ChatLinkKind; id: string }, agent: AgentRef): Promise<SupportMessage> {
  if (isWhatsAppChat(session) && !windowOf(session).open) throw windowClosed()
  const dest = await destinationOf(input.kind, input.id)
  if (!dest) throw new InboxError('That offer or collection is not available any more.', 404)
  const url = await smsShortUrl(productLink(`${await storeBaseUrlAsync()}${dest.path}`))
  const chat = await takeChat(session, agent)
  return postMessage({ session: chat, sender: 'admin', adminId: agent.adminId, text: `${dest.title}\n${url}` })
}
