import 'server-only'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { askedSql, PRODUCT_IN_STOCK_SQL } from '@/lib/queries/shared'
import type { AskedPrice } from '@/lib/catalog/asked-price'
import { storeBaseUrlAsync, currentBrandNameAsync } from '@/lib/catalog/brand'
import { phone10 } from '@/lib/orders/by-phone'
import { normalizeWhatsAppPhone, sendBackInStockWhatsApp } from '@/lib/shared/whatsapp'
import { getMessage, postMessage } from '@/lib/support/messages'
import type { SessionRow } from '@/lib/support/sessions'
import { chatPhone } from '@/lib/support/inbox/common'
import { findUserByPhone } from '@/lib/support/inbox/context'
import { InboxError } from '@/lib/support/inbox/errors'
import type { CatalogMatch } from '@/lib/support/inbox-types'
import { productLink } from './products'
import { getTranslator } from '@jeffi/i18n/load'
import { recipientLocale } from '@/lib/messaging/recipient-locale'
import { oneForRecipient } from '@/lib/messaging/content'
import { ITEM_NAME } from '@/lib/i18n/content/entities/messaging'

// "Notify when back in stock" from a chat, and the sweep that finally sends them. A row is claimed (notified = true)
// before anything is sent, so two overlapping sweeps never message twice; rows nothing could be sent for are released.
// Only requests from the last 90 days are sent (older storefront rows were never notified and are stale).

export interface StockVariant {
  variantId: string
  name: string
  sku: string | null
  price: number
  /** What the shop asks for it, where it has a price. */
  asked?: AskedPrice
  inStock: boolean
}
export type StockedMatch = CatalogMatch & { inStock: boolean; variants: StockVariant[] }

export const MAX_ALERT_ITEMS = 10
export const SWEEP_CAP = 25
const VARIANTS_SHOWN = 8

/** A variant is in stock when it (or, for one with sub-variants, one of them) is not 'Out of Stock'. */
export const VARIANT_IN_STOCK_SQL = (a: string) => `(CASE
  WHEN EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = ${a}.id AND sv.is_active = true)
    THEN EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = ${a}.id AND sv.is_active = true AND sv.stock_status != 'Out of Stock')
  ELSE ${a}.stock_status != 'Out of Stock'
END)`

/** The picker's search results with each product's stock state and its active variants (in stock or not). */
export async function withStock(matches: CatalogMatch[]): Promise<StockedMatch[]> {
  const ids = [...new Set(matches.map(m => m.productId))]
  if (!ids.length) return []
  const [prods, vars] = await Promise.all([
    queryMany<{ id: string; in_stock: boolean }>(`SELECT p.id::text, ${PRODUCT_IN_STOCK_SQL} AS in_stock FROM products p WHERE p.id = ANY($1::uuid[])`, [ids]),
    queryMany<{ id: string; product_id: string; variant_name: string; sku: string | null; price: number | null; asked: AskedPrice | null; in_stock: boolean }>(
      `SELECT pv.id::text, pv.product_id::text, pv.variant_name, pv.sku, pv.price::float AS price, ${askedSql('pv.id')} AS asked, ${VARIANT_IN_STOCK_SQL('pv')} AS in_stock
         FROM product_variants pv JOIN products p ON p.id = pv.product_id AND p.has_variants
        WHERE pv.product_id = ANY($1::uuid[]) AND pv.is_active = true ORDER BY pv.variant_name`,
      [ids]
    ),
  ])
  const inStock = new Map(prods.map(p => [p.id, p.in_stock]))
  const byProduct = new Map<string, StockVariant[]>()
  for (const v of vars) {
    const list = byProduct.get(v.product_id) ?? []
    if (list.length < VARIANTS_SHOWN) list.push({ variantId: v.id, name: v.variant_name, sku: v.sku, price: Number(v.price ?? 0), asked: v.asked ?? undefined, inStock: !!v.in_stock })
    byProduct.set(v.product_id, list)
  }
  return matches.map(m => ({ ...m, inStock: inStock.get(m.productId) ?? !/out/i.test(m.stockStatus ?? ''), variants: byProduct.get(m.productId) ?? [] }))
}

export interface AlertItem {
  productId: string
  variantId?: string | null
}

async function isInStockNow(productId: string, variantId?: string | null): Promise<boolean | null> {
  if (variantId) {
    const v = await queryOne<{ in_stock: boolean }>(`SELECT ${VARIANT_IN_STOCK_SQL('pv')} AS in_stock FROM product_variants pv WHERE pv.id = $1 AND pv.product_id = $2 AND pv.is_active = true`, [variantId, productId])
    return v ? !!v.in_stock : null
  }
  const p = await queryOne<{ in_stock: boolean }>(`SELECT ${PRODUCT_IN_STOCK_SQL} AS in_stock FROM products p WHERE p.id = $1 AND p.is_active = true`, [productId])
  return p ? !!p.in_stock : null
}

/** Register this chat's phone (and the customer's email when the account is known) for the out-of-stock items. */
export async function registerBackInStock(session: SessionRow, items: AlertItem[]): Promise<{ registered: AlertItem[]; email: boolean }> {
  if (!items.length || items.length > MAX_ALERT_ITEMS) throw new InboxError(`Pick between 1 and ${MAX_ALERT_ITEMS} items.`, 400)
  const raw = await chatPhone(session)
  const phone = normalizeWhatsAppPhone(raw)
  if (!phone || phone10(phone).length < 10) throw new InboxError('This chat has no phone number to notify.', 422)
  const userId = session.user_id ?? (await findUserByPhone(phone10(phone)))
  const email = ((userId ? (await queryOne<{ email: string | null }>(`SELECT email FROM users WHERE id = $1`, [userId]))?.email : null) ?? session.contact_email ?? '').trim().toLowerCase() || null
  const registered: AlertItem[] = []
  for (const it of items) {
    const stock = await isInStockNow(it.productId, it.variantId)
    if (stock === null) throw new InboxError('An item in this list is not available any more.', 404)
    if (stock) throw new InboxError('That item is in stock already: send it as a product instead.', 409)
    // The email goes on this row only when the product has no row for it yet (the storefront form's unique key).
    await query(
      `INSERT INTO back_in_stock_notify (product_id, variant_id, email, phone, session_id, source)
       VALUES ($1, $2, CASE WHEN $3::text IS NOT NULL AND NOT EXISTS (SELECT 1 FROM back_in_stock_notify WHERE product_id = $1 AND lower(email) = $3::text) THEN $3::text END, $4, $5, 'whatsapp')
       ON CONFLICT (product_id, phone) WHERE phone IS NOT NULL
       DO UPDATE SET variant_id = EXCLUDED.variant_id, session_id = EXCLUDED.session_id, notified = false, notified_at = NULL`,
      [it.productId, it.variantId ?? null, email, phone, session.id]
    )
    registered.push({ productId: it.productId, variantId: it.variantId ?? null })
  }
  return { registered, email: !!email }
}

/** What this chat is already waiting for (so the picker shows "We'll tell them"). */
export async function pendingBackInStock(sessionId: string): Promise<AlertItem[]> {
  const rows = await queryMany<{ product_id: string; variant_id: string | null }>(`SELECT product_id::text, variant_id::text FROM back_in_stock_notify WHERE session_id = $1 AND notified = false`, [sessionId])
  return rows.map(r => ({ productId: r.product_id, variantId: r.variant_id }))
}

interface Claimed {
  id: string
  product_id: string
  variant_id: string | null
  email: string | null
  phone: string | null
  session_id: string | null
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)

/** The meta chat for this phone whose 24 h window is open: the one the customer asked in, else their latest. */
async function openChatFor(c: Claimed): Promise<SessionRow | null> {
  return queryOne<SessionRow>(
    `SELECT * FROM support_sessions
      WHERE channel = 'whatsapp' AND wa_provider = 'meta' AND status = 'open' AND wa_window_expires_at > now()
        AND (id = $1::uuid OR right(regexp_replace(COALESCE(contact_phone, ''), '\\D', '', 'g'), 10) = $2)
      ORDER BY (id = $1::uuid) DESC, COALESCE(last_message_at, created_at) DESC LIMIT 1`,
    [c.session_id, phone10(c.phone)]
  )
}

async function sendOne(c: Claimed, p: { id: string; name: string; slug: string }, variantName: string | null, base: string): Promise<boolean> {
  // The product's name in one language (the store's translation, else as written).
  const labelIn = async (locale: string) => {
    const { name } = await oneForRecipient({ product_id: p.id, name: p.name }, locale, ITEM_NAME)
    return variantName ? `${name} (${variantName})` : name
  }
  const label = await labelIn('en')
  const link = productLink(`${base}/products/${encodeURIComponent(p.slug)}`)
  let sent = false
  if (c.phone) {
    try {
      const chat = await openChatFor(c)
      if (chat) {
        const locale = await recipientLocale({ userId: chat.user_id, phone: c.phone })
        const t = await getTranslator(locale, 'messaging')
        const m = await postMessage({ session: chat, sender: 'admin', text: `${t('stock.backInStock', { product: await labelIn(locale) })}\n${link}`, lang: locale, entityType: 'product', entityId: p.id })
        sent = (await getMessage(m.id))?.message.status !== 'failed'
      } else {
        // The approved English template takes the English name; their language's template, theirs.
        const locale = await recipientLocale({ phone: c.phone })
        const localized = locale === 'en' ? undefined : await labelIn(locale)
        sent = await sendBackInStockWhatsApp({ phone: c.phone, product: label, localized, entity: { entityType: 'product', entityId: p.id } })
      }
    } catch (err) {
      console.error('[stock-alerts] whatsapp', err instanceof Error ? err.message : err)
    }
  }
  if (c.email) {
    try {
      const [{ sendRestockEmail }, { sendAuditedMail }] = await Promise.all([import('@/lib/shared/automation-emails'), import('@/lib/shared/mail-audit')])
      const user = await queryOne<{ id: string }>(`SELECT id::text FROM users WHERE lower(email) = lower($1) AND deleted_at IS NULL LIMIT 1`, [c.email])
      let ok = user ? (await sendRestockEmail(user.id, p)).ok : false
      if (!ok) {
        // Asked for by the customer, so it also goes when the campaign path declines (no account, opted out, sent before).
        const brand = await currentBrandNameAsync().catch(() => '')
        const { mailFor } = await import('@/lib/email/recipient')
        const m = await mailFor('email.stockAlert', { kind: 'customer', userId: user?.id, email: c.email })
        const named = await labelIn(m.locale)
        const values = { product: esc(named), brand: esc(brand), strong: (chunks: string) => `<strong>${chunks}</strong>` }
        await sendAuditedMail({
          to: c.email,
          subject: m.t('subject', { product: named }),
          html: `<p>${m.t.markup(brand ? 'bodyAt' : 'body', values)}</p><p><a href="${esc(await m.url(link))}">${m.t('view')}</a></p>`,
          locale: m.locale,
          kind: 'automation',
          templateName: 'restock',
          entityType: 'products',
          entityId: p.id,
          userId: user?.id ?? null,
        })
        ok = true
      }
      sent = sent || ok
    } catch (err) {
      console.error('[stock-alerts] email', err instanceof Error ? err.message : err)
    }
  }
  return sent
}

/** Per store, every minute: tell the people waiting for items that are back. At most SWEEP_CAP rows a run. */
export async function sweepBackInStock(): Promise<{ claimed: number; sent: number; released: number }> {
  const claimed = await queryMany<Claimed>(
    `WITH due AS (
       SELECT b.id FROM back_in_stock_notify b
         JOIN products p ON p.id = b.product_id AND p.is_active = true
         LEFT JOIN product_variants pv ON pv.id = b.variant_id
        WHERE b.notified = false
          AND b.created_at > now() - interval '90 days'
          AND (b.notified_at IS NULL OR b.notified_at < now() - interval '6 hours')
          AND (CASE WHEN b.variant_id IS NOT NULL THEN (pv.is_active = true AND ${VARIANT_IN_STOCK_SQL('pv')}) ELSE ${PRODUCT_IN_STOCK_SQL} END)
        ORDER BY random() LIMIT $1 FOR UPDATE OF b SKIP LOCKED)
     UPDATE back_in_stock_notify n SET notified = true, notified_at = now() FROM due WHERE n.id = due.id
     RETURNING n.id::text, n.product_id::text, n.variant_id::text, n.email, n.phone, n.session_id::text`,
    [SWEEP_CAP]
  )
  if (!claimed.length) return { claimed: 0, sent: 0, released: 0 }
  const [products, variants, base] = await Promise.all([
    queryMany<{ id: string; name: string; slug: string }>(`SELECT id::text, name, slug FROM products WHERE id = ANY($1::uuid[])`, [[...new Set(claimed.map(c => c.product_id))]]),
    queryMany<{ id: string; variant_name: string }>(`SELECT id::text, variant_name FROM product_variants WHERE id = ANY($1::uuid[])`, [claimed.flatMap(c => (c.variant_id ? [c.variant_id] : []))]),
    storeBaseUrlAsync().catch(() => ''),
  ])
  const prod = new Map(products.map(p => [p.id, p]))
  const vname = new Map(variants.map(v => [v.id, v.variant_name]))
  const release: string[] = []
  let sent = 0
  for (const c of claimed) {
    const p = prod.get(c.product_id)
    if (!p || (!c.phone && !c.email)) continue
    if (await sendOne(c, p, c.variant_id ? vname.get(c.variant_id) ?? null : null, base)) sent++
    else release.push(c.id)
  }
  // notified_at on an unnotified row is the last failed try: retried after 6 hours, not every minute.
  if (release.length) await query(`UPDATE back_in_stock_notify SET notified = false WHERE id = ANY($1::uuid[])`, [release])
  return { claimed: claimed.length, sent, released: release.length }
}
