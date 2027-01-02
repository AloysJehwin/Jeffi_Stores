import { query, queryMany, queryOne, getClient } from '@/lib/shared/db'
import { VARIANT_MIN_PRICE_SQL, EFFECTIVE_STOCK_SQL } from '@/lib/queries'
import { promptLocale } from '@/lib/ai/prompt-locale'
import { embedWithModel, findSimilarCustomers, LEGACY_EMBED_MODEL } from '@/lib/shared/rag'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { SALES_TOOLS } from './sales'
import { MARKETING_TOOLS } from './marketing'
import { CATALOG_TOOLS } from './catalog'
import { CONTROLS_TOOLS } from './controls'
import { CUSTOMER_OPS_TOOLS } from './customer-ops'
import { ENQUIRY_TOOLS } from './enquiries'
import { TASK_TOOLS } from './tasks'
import { OPERATIONS_TOOLS } from './operations'
import { GOOGLE_ADS_TOOLS } from './google-ads'
import { ORDER_TOOLS } from './orders'
import { dedicatedOrderTool, type AgentActor } from '../permissions'
import type { KitTool } from '../kit'
import { storeRegion, toolFor } from '../region'
import { ok, err } from '../tool-envelope'
import { readStoredAttachment } from '../files'
import { repoRoot } from '@/lib/shared/paths'
import { normalizeQuery } from '@jeffi/list-filters'
import { orderAddressSql } from '@jeffi/gst'
import { orderItemPiecesSql } from '@/lib/orders/unit-conversion'
import { placed, realized } from '@/lib/crm/customer-orders'
import { hasScope } from '@/lib/auth/scopes'
import { getEntity } from '@/lib/filters/registry'
import { listRows } from '@/lib/filters/run'
import { mayRead } from '@/lib/filters/scopes'
import { withDefaultWindow } from '@/lib/filters/window'
import { CHANGE_LOG_KINDS, getChangeLog } from '@/lib/admin/change-log'
import { KIND_NOUN, fieldLabel, formatWhen, headline, showValue, textOf } from '@/lib/admin/change-log-format'

function vec(arr: number[]) {
  return '[' + arr.join(',') + ']'
}
function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

const FORBIDDEN_TABLES = [
  'admins',
  'admin_agent_messages',
  'admin_agent_actions',
  'admin_sessions',
  'payment_methods',
  'razorpay_webhooks',
  'webhook_events',
  'schema_migrations',
  'ai_cache',
  'embeddings',
]
const FORBIDDEN_COLUMNS = ['password_hash', 'password', 'totp_secret', 'reset_token', 'razorpay_signature']
const SQL_BLOCKLIST_RE = new RegExp(`\\b(${[...FORBIDDEN_TABLES, ...FORBIDDEN_COLUMNS].join('|')})\\b`, 'i')
const SQL_DML_RE =
  /\b(insert|update|delete|drop|truncate|alter|create|grant|revoke|copy|vacuum|analyze|reindex|comment|cluster|lock|listen|notify|set\s+role|reset\s+role)\b/i

export interface ToolInputSchema {
  type: 'object'
  properties: Record<
    string,
    { type: string; description?: string; default?: unknown; minimum?: number; maximum?: number; enum?: string[] }
  >
  required?: string[]
}

export interface ToolDef {
  name: string
  description: string
  inputSchema: ToolInputSchema
  mutating: boolean
  /** `actor` is the admin chatting; tools that depend on the role (overrides) read it. */
  handler: (input: Record<string, unknown>, actor?: AgentActor) => Promise<unknown>
  abroad?: KitTool['abroad']
}

export const TOOLS: ToolDef[] = [
  {
    name: 'search_products',
    description:
      'Semantic product search over the catalog. Use for "find me X" / "products like Y" queries. Returns ranked candidates with current price, stock_status (what the store sells on) and inventory_qty (units on hand).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Natural language description of what you want.' },
        limit: { type: 'integer', default: 10, minimum: 1, maximum: 50 },
      },
      required: ['query'],
    },
    mutating: false,
    handler: async ({ query: q, limit }) => {
      const lim = clamp(typeof limit === 'number' ? limit : 10, 1, 50)
      const { vector: v, model } = await embedWithModel(String(q))
      // Only vectors of the query's model are comparable; a store mid-switch falls back to name matching.
      const ids = await queryMany<{ source_table: string; source_id: string; sim: number }>(
        `SELECT source_table, source_id, 1 - (embedding <=> $1::vector) AS sim
         FROM embeddings WHERE source_table IN ('products', 'product_variants')
           AND COALESCE(embedding_model, '${LEGACY_EMBED_MODEL}') = $3
         ORDER BY embedding <=> $1::vector LIMIT $2`,
        [vec(v), lim * 2, model]
      ).catch(() => [])

      const productIds: string[] = []
      for (const r of ids) {
        if (r.source_table === 'products' && !productIds.includes(r.source_id)) productIds.push(r.source_id)
      }
      if (ids.length === 0) {
        const words = String(q)
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter(w => w.length >= 3)
          .slice(0, 3)
        for (const word of words) {
          const hits = await queryMany<{ id: string }>(
            `SELECT id::text FROM products WHERE is_active = TRUE AND (name ILIKE $1 OR sku ILIKE $1) LIMIT $2`,
            [`%${word}%`, lim]
          ).catch(() => [] as { id: string }[])
          for (const h of hits) if (!productIds.includes(h.id)) productIds.push(h.id)
        }
      }
      const variantSrcIds = ids.filter(r => r.source_table === 'product_variants').map(r => r.source_id)
      if (variantSrcIds.length) {
        const vp = await queryMany<{ product_id: string }>(
          `SELECT product_id::text FROM product_variants WHERE id = ANY($1::uuid[])`,
          [variantSrcIds]
        )
        for (const r of vp) if (!productIds.includes(r.product_id)) productIds.push(r.product_id)
      }
      if (productIds.length === 0) {
        return ok({ summary: `No products matched "${String(q).slice(0, 60)}".`, count: 0, data: { products: [] } })
      }
      const rows = await queryMany(
        `SELECT p.id::text, p.name, p.slug, p.sku,
                COALESCE(NULLIF(${VARIANT_MIN_PRICE_SQL}, 0), p.base_price, 0)::float AS price,
                p.stock_status, ${EFFECTIVE_STOCK_SQL}::int AS inventory_qty,
                b.name AS brand, c.name AS category
         FROM products p LEFT JOIN brands b ON b.id = p.brand_id LEFT JOIN categories c ON c.id = p.category_id
         WHERE p.id = ANY($1::uuid[]) AND p.is_active = TRUE`,
        [productIds.slice(0, lim)]
      )
      const order = new Map(productIds.map((id, i) => [id, i]))
      const sorted = rows.sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999))
      const top = sorted
        .slice(0, 3)
        .map((r: any) => r.name)
        .filter(Boolean)
      return ok({
        summary:
          sorted.length === 1
            ? `Found 1 product: ${top[0] || ''}.`
            : `Found ${sorted.length} products${top.length > 0 ? ` (top: ${top.join(', ')})` : ''}.`,
        count: sorted.length,
        data: { products: sorted },
        displayHints: { primaryField: 'name', itemNoun: 'product' },
      })
    },
  },
  {
    name: 'get_product',
    description:
      'Fetch full product details by id or slug, including stock_status (what the store sells on), inventory_qty (units on hand) and inventory_sync (whether the status follows the units).',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, slug: { type: 'string' } },
    },
    mutating: false,
    handler: async ({ id, slug }) => {
      if (!id && !slug) throw new Error('Provide id or slug')
      const row = await queryOne(
        `SELECT p.id::text, p.name, p.slug, p.sku, p.short_description, p.description,
                COALESCE(NULLIF(${VARIANT_MIN_PRICE_SQL}, 0), p.base_price, 0)::text AS price,
                p.mrp::text AS mrp, p.gst_percentage,
                p.stock_status, (${EFFECTIVE_STOCK_SQL})::int AS inventory_qty, p.inventory_sync, p.low_stock_threshold,
                p.is_active, p.has_variants, p.hsn_code,
                b.name AS brand, c.name AS category
         FROM products p LEFT JOIN brands b ON b.id = p.brand_id LEFT JOIN categories c ON c.id = p.category_id
         WHERE p.id = $1::uuid OR p.slug = $2 LIMIT 1`,
        [id || '00000000-0000-0000-0000-000000000000', slug || '']
      )
      return row || { error: 'Product not found' }
    },
  },
  {
    name: 'get_product_variants',
    description: 'List variants for a product, each with stock_status (what the store sells on) and inventory_qty (units on hand).',
    inputSchema: {
      type: 'object',
      properties: { productId: { type: 'string' } },
      required: ['productId'],
    },
    mutating: false,
    handler: async ({ productId }) => {
      const rows = await queryMany(
        `SELECT id::text, variant_name, sku, price::text, mrp::text,
                stock_status, inventory_quantity AS inventory_qty, is_active
         FROM product_variants WHERE product_id = $1::uuid ORDER BY variant_name`,
        [productId]
      )
      return { variants: rows }
    },
  },
  {
    name: 'find_similar_products',
    description: 'Given a product id, find semantically similar products from the catalog.',
    inputSchema: {
      type: 'object',
      properties: {
        productId: { type: 'string' },
        limit: { type: 'integer', default: 10, minimum: 1, maximum: 50 },
      },
      required: ['productId'],
    },
    mutating: false,
    handler: async ({ productId, limit }) => {
      const lim = clamp(typeof limit === 'number' ? limit : 10, 1, 50)
      const src = await queryOne<{ embedding: string; embedding_model: string | null }>(
        `SELECT embedding::text, embedding_model FROM embeddings WHERE source_table = 'products' AND source_id = $1 LIMIT 1`,
        [String(productId)]
      ).catch(() => null)
      if (!src) return { products: [], note: 'Product has no embedding yet.' }
      const rows = await queryMany<{ source_id: string; sim: number }>(
        `SELECT source_id, 1 - (embedding <=> $1::vector) AS sim
         FROM embeddings WHERE source_table = 'products' AND source_id != $2
           AND COALESCE(embedding_model, '${LEGACY_EMBED_MODEL}') = $4
         ORDER BY embedding <=> $1::vector LIMIT $3`,
        [src.embedding, productId, lim, src.embedding_model || LEGACY_EMBED_MODEL]
      )
      const ids = rows.map(x => x.source_id)
      if (ids.length === 0) return { products: [] }
      const out = await queryMany(
        `SELECT p.id::text, p.name, p.slug, p.sku,
                COALESCE(NULLIF(${VARIANT_MIN_PRICE_SQL}, 0), p.base_price)::text AS price,
                p.stock_status, ${EFFECTIVE_STOCK_SQL}::int AS inventory_qty
         FROM products p WHERE p.id = ANY($1::uuid[]) AND p.is_active = TRUE`,
        [ids]
      )
      return { products: out }
    },
  },
  {
    name: 'search_customers',
    description:
      'Search customers by name / email / phone fragments. Uses semantic search on the replica when available, falls back to SQL ILIKE.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'integer', default: 10, minimum: 1, maximum: 50 },
      },
      required: ['query'],
    },
    mutating: false,
    handler: async ({ query: q, limit }) => {
      const lim = clamp(typeof limit === 'number' ? limit : 10, 1, 50)
      const queryStr = String(q || '').trim()

      // The RAG replica indexes only the platform store's customers, so tenants go straight to SQL.
      const similar = (await resolveTenantId()) ? [] : await findSimilarCustomers(queryStr, lim).catch(() => [])
      const ids = similar.map(r => r.source_id)

      if (ids.length > 0) {
        const out = await queryMany(
          `SELECT u.id::text, u.email, u.first_name, u.last_name, u.phone, u.created_at,
                  COALESCE((SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND ${realized('o')}), 0)::int AS paid_orders,
                  COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE o.user_id = u.id AND ${realized('o')}), 0)::text AS lifetime_value
           FROM users u WHERE u.id = ANY($1::uuid[])`,
          [ids]
        )
        return { customers: out, source: 'semantic' }
      }

      // Fallback: SQL ILIKE on name / email / phone
      const out = await queryMany(
        `SELECT u.id::text, u.email, u.first_name, u.last_name, u.phone, u.created_at,
                COALESCE((SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND ${realized('o')}), 0)::int AS paid_orders,
                COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE o.user_id = u.id AND ${realized('o')}), 0)::text AS lifetime_value
         FROM users u
         WHERE u.is_guest = false
           AND (u.email ILIKE $1 OR u.first_name ILIKE $1 OR u.last_name ILIKE $1
                OR (u.first_name || ' ' || u.last_name) ILIKE $1 OR u.phone ILIKE $1)
         ORDER BY u.created_at DESC LIMIT $2`,
        [`%${queryStr}%`, lim]
      )
      return { customers: out, source: 'sql_fallback' }
    },
  },
  {
    name: 'get_recent_customers',
    description:
      'List customers who signed up recently, ordered by registration date descending. Use for "who joined in the last N days" or "new customers" queries.',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'integer', default: 7, minimum: 1, maximum: 90 },
        limit: { type: 'integer', default: 20, minimum: 1, maximum: 100 },
      },
    },
    mutating: false,
    handler: async ({ days, limit }) => {
      const d = clamp(typeof days === 'number' ? days : 7, 1, 90)
      const lim = clamp(typeof limit === 'number' ? limit : 20, 1, 100)
      const rows = await queryMany(
        `SELECT u.id::text, u.email, u.first_name, u.last_name, u.phone, u.created_at,
                COALESCE((SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND ${realized('o')}), 0)::int AS paid_orders
         FROM users u
         WHERE u.created_at >= NOW() - ($1 || ' days')::interval
           AND u.is_guest = false
         ORDER BY u.created_at DESC
         LIMIT $2`,
        [d, lim]
      )
      return { customers: rows, days: d, count: rows.length }
    },
  },
  {
    name: 'get_customer',
    description: 'Fetch a customer by id or email, including order count and lifetime value.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, email: { type: 'string' } },
    },
    mutating: false,
    handler: async ({ id, email }) => {
      if (!id && !email) throw new Error('Provide id or email')
      const row = await queryOne(
        `SELECT u.id::text, u.email, u.first_name, u.last_name, u.phone, u.is_guest, u.marketing_opt_out, u.created_at,
                COALESCE((SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND ${placed('o')}), 0)::int AS total_orders,
                COALESCE((SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND ${realized('o')}), 0)::int AS paid_orders,
                COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE o.user_id = u.id AND ${realized('o')}), 0)::text AS lifetime_value,
                (SELECT MAX(o.created_at) FROM orders o WHERE o.user_id = u.id AND ${placed('o')}) AS last_order_at
         FROM users u WHERE u.id = $1::uuid OR u.email = $2 LIMIT 1`,
        [id || '00000000-0000-0000-0000-000000000000', email || '']
      )
      return row || { error: 'Customer not found' }
    },
  },
  {
    name: 'get_recent_orders',
    description: 'Recent orders, optionally filtered by user, status, or days back.',
    inputSchema: {
      type: 'object',
      properties: {
        userId: { type: 'string' },
        status: { type: 'string', description: 'pending|confirmed|processing|shipped|delivered|granted (digital: access granted)|cancelled' },
        days: { type: 'integer', default: 7, minimum: 1, maximum: 365 },
        limit: { type: 'integer', default: 20, minimum: 1, maximum: 100 },
      },
    },
    mutating: false,
    handler: async ({ userId, status, days, limit }) => {
      const lim = clamp(typeof limit === 'number' ? limit : 20, 1, 100)
      const d = clamp(typeof days === 'number' ? days : 7, 1, 365)
      const params: unknown[] = [d]
      const where = [`o.created_at > NOW() - ($1 || ' days')::interval`]
      if (userId) {
        params.push(userId)
        where.push(`o.user_id = $${params.length}::uuid`)
      }
      if (status) {
        params.push(status)
        where.push(`o.status = $${params.length}`)
      }
      params.push(lim)
      const rows = await queryMany(
        `SELECT o.id::text, o.order_number, o.status, o.payment_status, o.total_amount::text, o.created_at,
                u.email AS customer_email, u.first_name || ' ' || u.last_name AS customer_name
         FROM orders o LEFT JOIN users u ON u.id = o.user_id
         WHERE ${where.join(' AND ')}
         ORDER BY o.created_at DESC LIMIT $${params.length}`,
        params
      )
      return { orders: rows, truncated: rows.length === lim }
    },
  },
  {
    name: 'get_order',
    description: 'Full order detail including line items.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, orderNumber: { type: 'string' } },
    },
    mutating: false,
    handler: async ({ id, orderNumber }) => {
      if (!id && !orderNumber) throw new Error('Provide id or orderNumber')
      const order = await queryOne<any>(
        `SELECT o.id::text, o.order_number, o.status, o.payment_status, o.subtotal::text, o.discount_amount::text,
                o.tax_amount::text, o.shipping_amount::text, o.total_amount::text, o.notes, o.created_at, o.delivered_at,
                ${orderAddressSql('o')} AS shipping_address,
                u.email AS customer_email, u.first_name || ' ' || u.last_name AS customer_name, u.phone
         FROM orders o LEFT JOIN users u ON u.id = o.user_id
         WHERE o.id = $1::uuid OR o.order_number = $2 LIMIT 1`,
        [id || '00000000-0000-0000-0000-000000000000', orderNumber || '']
      )
      if (!order) return { error: 'Order not found' }
      const items = await queryMany(
        `SELECT product_name, product_sku, variant_name, quantity::text, unit_price::text, total_price::text
         FROM order_items WHERE order_id = $1::uuid ORDER BY id`,
        [order.id]
      )
      return { ...order, items }
    },
  },
  {
    name: 'get_low_stock_products',
    description:
      'Products whose units on hand (inventory_qty, rolled up over variants) are at or below a threshold, sorted by 30-day sales volume descending. For restocking. This filters on inventory, not stock status; each row also carries stock_status.',
    inputSchema: {
      type: 'object',
      properties: {
        threshold: { type: 'integer', default: 10, minimum: 0, maximum: 1000 },
        limit: { type: 'integer', default: 50, minimum: 1, maximum: 200 },
      },
    },
    mutating: false,
    handler: async ({ threshold, limit }) => {
      const lim = clamp(typeof limit === 'number' ? limit : 50, 1, 200)
      const t = clamp(typeof threshold === 'number' ? threshold : 10, 0, 1000)
      const rows = await queryMany(
        `SELECT p.id::text, p.name, p.sku,
                p.stock_status, (${EFFECTIVE_STOCK_SQL}) AS inventory_qty,
                COALESCE(NULLIF(${VARIANT_MIN_PRICE_SQL}, 0), p.base_price)::text AS price,
                b.name AS brand,
                COALESCE(SUM(${orderItemPiecesSql()}) FILTER (WHERE o.created_at >= NOW() - INTERVAL '30 days' AND o.payment_status = 'paid'), 0)::int AS sold_30d
         FROM products p
         LEFT JOIN brands b ON b.id = p.brand_id
         LEFT JOIN order_items oi ON oi.product_id = p.id
         LEFT JOIN orders o ON o.id = oi.order_id
         WHERE p.is_active = TRUE AND (${EFFECTIVE_STOCK_SQL}) <= $1
         GROUP BY p.id, p.name, p.sku, p.base_price, p.inventory_quantity, p.has_variants, p.stock_status, b.name
         ORDER BY sold_30d DESC, (${EFFECTIVE_STOCK_SQL}) ASC LIMIT $2`,
        [t, lim]
      )
      return { products: rows, threshold: t, count: rows.length, truncated: rows.length === lim }
    },
  },
  {
    name: 'get_campaign_stats',
    description:
      'Performance for behavioral campaigns. Sent / opened / clicked / converted, optionally for a single campaign.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', description: 'Campaign kind slug. Omit for all.' },
        days: { type: 'integer', default: 30, minimum: 1, maximum: 365 },
      },
    },
    mutating: false,
    handler: async ({ kind, days }) => {
      const d = clamp(typeof days === 'number' ? days : 30, 1, 365)
      const params: unknown[] = [d]
      let where = `WHERE sent_at > NOW() - ($1 || ' days')::interval`
      if (kind) {
        params.push(kind)
        where += ` AND campaign_kind = $${params.length}`
      }
      const rows = await queryMany(
        `SELECT campaign_kind,
                COUNT(*)::int AS sent,
                COUNT(*) FILTER (WHERE opened_at IS NOT NULL)::int AS opened,
                COUNT(*) FILTER (WHERE clicked_at IS NOT NULL)::int AS clicked,
                COUNT(*) FILTER (WHERE converted_at IS NOT NULL)::int AS converted
         FROM email_campaigns_sent ${where} GROUP BY campaign_kind ORDER BY sent DESC`,
        params
      )
      return { window_days: d, campaigns: rows }
    },
  },
  {
    name: 'send_test_email',
    description:
      'Propose sending a test email of a campaign template to a specific email address. The admin must approve before it sends. Use this when a user asks to test how a campaign looks.',
    inputSchema: {
      type: 'object',
      properties: {
        campaignKind: { type: 'string', description: 'The campaign kind slug, e.g. abandoned_cart.' },
        toEmail: { type: 'string', description: 'Recipient email address for the test send.' },
      },
      required: ['campaignKind', 'toEmail'],
    },
    mutating: true,
    handler: async ({ campaignKind, toEmail }) => {
      if (!campaignKind || !toEmail || !String(toEmail).includes('@')) throw new Error('Invalid args')
      const PRODUCT_ANNOUNCEMENT_KINDS = ['featured_products', 'product_announcement', 'featured', 'products']
      if (PRODUCT_ANNOUNCEMENT_KINDS.includes(String(campaignKind).toLowerCase())) {
        throw new Error(
          'send_test_email is for automated campaign templates only. To send a featured products email to one address, call list_featured_products to get productIds, then propose_product_announcement_email with audience="test_only" and testEmail set.'
        )
      }
      const c = await queryOne(`SELECT kind, name FROM campaigns WHERE kind = $1`, [campaignKind])
      if (!c)
        throw new Error(
          `Unknown campaign kind "${campaignKind}". Valid kinds: abandoned_cart, abandoned_checkout, post_purchase, price_drop, restock, review_reminder, thank_you_for_your_purchase, winback_90, winback_180`
        )
      return {
        proposed: true,
        kind: 'send_test_email',
        payload: { campaignKind, toEmail, campaignName: c.name },
        confirmation: `Send a test of "${c.name}" (${campaignKind}) to ${toEmail}?`,
      }
    },
  },
  {
    name: 'toggle_campaign_enabled',
    description: 'Propose enabling or disabling a campaign. Admin must approve.',
    inputSchema: {
      type: 'object',
      properties: {
        campaignKind: { type: 'string' },
        enabled: { type: 'string', description: 'true or false' },
      },
      required: ['campaignKind', 'enabled'],
    },
    mutating: true,
    handler: async ({ campaignKind, enabled }) => {
      const c = await queryOne<{ kind: string; name: string; enabled: boolean }>(
        `SELECT kind, name, enabled FROM campaigns WHERE kind = $1`,
        [campaignKind]
      )
      if (!c) throw new Error(`Unknown campaign: ${campaignKind}`)
      const target = String(enabled).toLowerCase() === 'true'
      if (c.enabled === target) {
        return { proposed: false, info: `Campaign "${c.name}" is already ${target ? 'enabled' : 'disabled'}.` }
      }
      return {
        proposed: true,
        kind: 'toggle_campaign_enabled',
        payload: { campaignKind, enabled: target, campaignName: c.name },
        confirmation: `${target ? 'Enable' : 'Disable'} campaign "${c.name}"?`,
      }
    },
  },
  {
    name: 'list_admin_tools',
    description:
      'Introspection. Returns the names, descriptions, and mutating-flag of every tool the admin agent itself has access to. Use when the user asks "what can you do?" or wants a capabilities tour.',
    inputSchema: { type: 'object', properties: {} },
    mutating: false,
    handler: async () => {
      // In the words this store is offered them.
      const loc = promptLocale(await storeRegion())
      const own = TOOLS.flatMap(t => toolFor(t, loc) ?? [])
      return {
        tools: own.map(t => ({
          name: t.name,
          description: t.description,
          mutating: t.mutating,
          args: Object.keys(t.inputSchema.properties || {}),
        })),
        count: own.length,
      }
    },
  },
  {
    name: 'get_page_rows',
    description:
      "The rows of an admin list as the admin's filters show them: how many match, and the first rows (each row's id plus the list's export columns). Use the list and query from the page context for \"these\", \"this list\" or \"how many am I looking at\", and before proposing changes to those rows.",
    inputSchema: {
      type: 'object',
      properties: {
        list: { type: 'string', description: 'List key from the page context, e.g. orders' },
        query: { type: 'string', description: 'Filter query from the page context, e.g. status=confirmed&from=2026-10-01' },
        limit: { type: 'number', description: 'Rows to return', minimum: 1, maximum: 50, default: 20 },
        columns: { type: 'string', description: 'Comma-separated columns to keep, e.g. "sku,name"; all when omitted' },
      },
      required: ['list'],
    },
    mutating: false,
    handler: async (input, actor) => {
      const entity = getEntity(String(input.list ?? ''))
      if (!entity?.export) return err(`Unknown list: ${String(input.list).slice(0, 40)}`)
      if (!actor || !mayRead(actor, entity)) {
        return err(`You don't have access to the ${entity.noun.toLowerCase()} list.`)
      }
      const q = withDefaultWindow(entity, normalizeQuery(entity, new URLSearchParams(String(input.query ?? ''))))
      const { count, capped, rows } = await listRows(entity, q, clamp(Number(input.limit) || 20, 1, 50))
      const keep = String(input.columns ?? '').split(',').map(c => c.trim()).filter(Boolean)
      const compact = rows.map(r =>
        Object.fromEntries(
          Object.entries(r)
            .filter(([k, v]) => v != null && v !== '' && (!keep.length || k === 'id' || keep.includes(k)))
            .map(([k, v]) => [k, typeof v === 'string' && v.length > 80 ? `${v.slice(0, 80)}…` : v])
        )
      )
      // Wide rows: fewer of them rather than a cut-off result.
      while (compact.length > 5 && JSON.stringify(compact).length > 6000) compact.pop()
      return ok({
        summary: `${capped ? `Over ${count}` : count} ${entity.noun.toLowerCase()} match; showing the first ${compact.length}${compact.length < rows.length ? ' (pass columns for more)' : ''}.`,
        count,
        data: { list: entity.key, query: new URLSearchParams(q).toString(), capped, columns: entity.export.columns.map(c => c.key), rows: compact },
      })
    },
  },
  {
    name: 'read_attachment',
    description:
      'Read a file the admin attached in this chat (from the [attachment_id=...] note) and return everything it says as text: PDF or scanned PDF, photo or image (text plus a short description of what it shows), Word, Excel/CSV (each sheet as CSV), PowerPoint, OpenDocument or text/JSON/HTML. Use it for any attachment; for a quotation request use extract_quotation_lines_from_attachment instead. Audio and video cannot be read.',
    inputSchema: {
      type: 'object',
      properties: { attachment_id: { type: 'string', description: 'The attachment_id from the chat message.' } },
      required: ['attachment_id'],
    },
    mutating: false,
    handler: async (input, actor) => {
      const id = String(input.attachment_id ?? '').trim()
      if (!/^[0-9a-f-]{36}$/i.test(id)) return err('A valid attachment_id is required.')
      const row = await queryOne<{ id: string; mime_type: string; filename: string | null; data: Buffer; extracted_text: string | null }>(
        `SELECT id::text, mime_type, filename, data, extracted_text FROM admin_agent_attachments
          WHERE id = $1::uuid AND expires_at > NOW() AND ($2::uuid IS NULL OR admin_id = $2::uuid)`,
        [id, actor?.adminId ?? null]
      )
      if (!row) return err('Attachment not found or expired', undefined, 'Ask the admin to attach the file again.')
      const r = await readStoredAttachment(row, 'general')
      if (!r.ok) return err(`Could not read "${row.filename || 'the file'}"`, r.reason, r.hint)
      return ok({
        summary: `Read "${row.filename || row.mime_type}"${r.pages ? ` (${r.pages} page(s))` : ''}${r.truncated ? ', first 60,000 characters' : ''}.`,
        data: { filename: row.filename, mime_type: row.mime_type, text: r.text },
        meta: { cached: !!r.cached, source: r.source, pages: r.pages, model: r.model, truncated: r.truncated },
      })
    },
  },
  {
    name: 'get_change_log',
    description:
      "Who changed a record and when: status, payment and shipment moves, edits, items added or removed, each with the admin, customer or system (Razorpay, Delhivery) that made it. Use for \"when did this order's status change\", \"who edited this product\", \"what changed on this quotation\".",
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: Object.keys(CHANGE_LOG_KINDS), description: 'Record kind, e.g. order' },
        id: { type: 'string', description: 'Record id (the campaign kind for campaigns)' },
        fields: { type: 'string', description: 'Comma-separated fields to keep to, e.g. "status,payment_status"; all when omitted' },
        limit: { type: 'number', description: 'Changes to return, newest first', minimum: 1, maximum: 20, default: 10 },
      },
      required: ['kind', 'id'],
    },
    mutating: false,
    abroad: (_loc, t) => ({ description: t.description.replace('system (Razorpay, Delhivery)', 'system (a payment provider, a carrier)') }),
    handler: async (input, actor) => {
      const kind = String(input.kind ?? '')
      const def = CHANGE_LOG_KINDS[kind]
      if (!def) return err(`Unknown record kind: ${kind.slice(0, 40)}`)
      if (!actor || !hasScope(actor.role, actor.scopes, def.scope)) return err(`You don't have access to ${kind} records.`)
      const id = String(input.id ?? '').trim()
      if (!/^[\w-]{1,64}$/.test(id)) return err('A record id is required.')
      const fields = String(input.fields ?? '').split(',').map(f => f.trim()).filter(Boolean)
      const { items, next } = await getChangeLog(kind, id, { fields: fields.length ? fields : undefined, limit: 60 })
      const noun = KIND_NOUN[kind] ?? kind
      const region = await storeRegion()
      const rows = items.slice(0, clamp(Number(input.limit) || 10, 1, 20)).map(i => ({
        at: formatWhen(i.at, false, region.timeZone, region.country),
        by: i.actor.name,
        what: headline(i, noun, region.isIndia),
        changes: i.parts.flatMap(p =>
          p.changes.map(c => {
            const from = textOf(showValue(p.entityType, c.field, c.from, c.fromLabel, region))
            const to = textOf(showValue(p.entityType, c.field, c.to, c.toLabel, region))
            return `${p.child ? `${p.child.label}${p.child.name ? ` "${p.child.name}"` : ''} · ` : ''}${fieldLabel(c.field, region.isIndia)}: ${from} → ${to}`
          })
        ),
      }))
      return ok({
        summary: rows.length ? `${rows.length} change${rows.length === 1 ? '' : 's'}, newest first${next || items.length > rows.length ? '; older ones exist' : ''}.` : 'No changes recorded for this record.',
        count: rows.length,
        data: { kind, id, changes: rows },
      })
    },
  },
  {
    name: 'run_sql_readonly',
    description:
      'Run a single read-only SELECT against the live database for ad-hoc questions the other tools do not cover. Auto-wrapped in a READ ONLY transaction with a 5-second statement timeout; writes, DDL, and access to admins/payment_methods/password columns are blocked. Returns up to 100 rows. Prefer the dedicated tools when one fits.',
    inputSchema: {
      type: 'object',
      properties: {
        sql: {
          type: 'string',
          description: 'A single SELECT statement. No semicolons except at the end. No CTE writes.',
        },
      },
      required: ['sql'],
    },
    mutating: false,
    handler: async ({ sql }) => {
      const raw = String(sql || '')
        .trim()
        .replace(/;\s*$/, '')
      if (!raw) throw new Error('sql is required')
      if (raw.length > 4000) throw new Error('sql too long (max 4000 chars)')
      if (raw.includes(';')) throw new Error('semicolons not allowed inside the statement')
      if (!/^(with\b|select\b)/i.test(raw)) throw new Error('only SELECT or WITH...SELECT is permitted')
      if (SQL_DML_RE.test(raw)) throw new Error('write/DDL keywords are forbidden')
      if (SQL_BLOCKLIST_RE.test(raw)) throw new Error('query references a forbidden table or column')

      // Wrapped, so a statement with its own LIMIT or a closing comment stays valid.
      const guarded = `SELECT * FROM (${raw}\n) AS q LIMIT 100`
      const client = await getClient()
      try {
        await client.query('BEGIN READ ONLY')
        await client.query("SET LOCAL statement_timeout = '5s'")
        const result = await client.query(guarded)
        await client.query('ROLLBACK')
        return {
          rowCount: result.rowCount ?? result.rows.length,
          fields: result.fields?.map(f => f.name) || [],
          rows: result.rows.slice(0, 100),
          truncated: (result.rowCount ?? result.rows.length) >= 100,
        }
      } catch (err: any) {
        try {
          await client.query('ROLLBACK')
        } catch {}
        throw new Error(`SQL error: ${err?.message || err}`)
      } finally {
        client.release()
      }
    },
  },
  {
    name: 'find_customer_orders',
    description:
      'Look up a customer by name or email and return their orders, ordered by most recent first. Use when the user references "a customer\'s recent order" by name without an order number — call this first, then ask the admin to pick an order via the disambiguation flow.',
    inputSchema: {
      type: 'object',
      properties: {
        customerQuery: { type: 'string', description: 'Customer name or email fragment.' },
        limit: { type: 'integer', default: 10, minimum: 1, maximum: 50 },
      },
      required: ['customerQuery'],
    },
    mutating: false,
    handler: async ({ customerQuery, limit }) => {
      const lim = clamp(typeof limit === 'number' ? limit : 10, 1, 50)
      const q = String(customerQuery || '').trim()
      if (!q) throw new Error('customerQuery is required')
      const customers = await queryMany<{
        id: string
        email: string
        first_name: string | null
        last_name: string | null
      }>(
        `SELECT id::text, email, first_name, last_name
           FROM users
          WHERE email ILIKE $1
             OR first_name ILIKE $1
             OR last_name ILIKE $1
             OR (first_name || ' ' || last_name) ILIKE $1
          ORDER BY (CASE WHEN email ILIKE $1 THEN 0 ELSE 1 END), created_at DESC
          LIMIT 5`,
        [`%${q}%`]
      )
      if (customers.length === 0) {
        return { customers: [], orders: [], note: 'No matching customer found.' }
      }
      if (customers.length > 1) {
        return {
          needs_choice: true,
          choice_kind: 'customer',
          options: customers.map(c => ({
            id: c.id,
            label: `${(c.first_name || '') + ' ' + (c.last_name || '')}`.trim() || c.email,
            sublabel: c.email,
          })),
          note: 'Multiple customers match — ask the admin to pick one.',
        }
      }
      const c = customers[0]
      const orders = await queryMany<{
        id: string
        order_number: string
        status: string
        payment_status: string
        total_amount: string
        created_at: string
      }>(
        `SELECT id::text, order_number, status, payment_status, total_amount::text, created_at
           FROM orders
          WHERE user_id = $1::uuid
          ORDER BY created_at DESC
          LIMIT $2`,
        [c.id, lim]
      )
      return {
        customer: { id: c.id, email: c.email, name: `${c.first_name || ''} ${c.last_name || ''}`.trim() },
        orders,
      }
    },
  },
  {
    name: 'propose_order_delay_email',
    description:
      'Propose sending a delivery-delay notification email to the customer of a specific order. The admin must approve before it sends. Use when the user says things like "tell customer X their order #Y will be delayed by N days because Z". If the order number is missing, call find_customer_orders first and ask the admin to pick one.',
    inputSchema: {
      type: 'object',
      properties: {
        orderId: { type: 'string', description: 'Order UUID.' },
        orderNumber: { type: 'string', description: 'Alternative to orderId. Either is fine.' },
        delayDays: {
          type: 'integer',
          description: 'Number of days the order will be delayed (1-90).',
          minimum: 1,
          maximum: 90,
        },
        reason: {
          type: 'string',
          description:
            'Customer-facing reason. Keep it brief and honest. e.g. "courier strike", "stock shortage from supplier", "weather disruption".',
        },
      },
      required: ['delayDays', 'reason'],
    },
    mutating: true,
    handler: async ({ orderId, orderNumber, delayDays, reason }) => {
      const days = clamp(typeof delayDays === 'number' ? delayDays : 0, 1, 90)
      const reasonText = String(reason || '').trim()
      if (!reasonText) throw new Error('reason is required')
      if (reasonText.length > 280) throw new Error('reason too long (max 280 chars)')
      if (!orderId && !orderNumber) throw new Error('Provide orderId or orderNumber')

      const order = await queryOne<{
        id: string
        order_number: string
        status: string
        user_id: string
        customer_email: string
        customer_name: string
      }>(
        `SELECT o.id::text, o.order_number, o.status, o.user_id::text,
                u.email AS customer_email,
                COALESCE(NULLIF(TRIM(u.first_name || ' ' || COALESCE(u.last_name, '')), ''), u.email) AS customer_name
           FROM orders o
           LEFT JOIN users u ON u.id = o.user_id
          WHERE o.id = $1::uuid OR o.order_number = $2
          LIMIT 1`,
        [orderId || '00000000-0000-0000-0000-000000000000', orderNumber || '']
      )
      if (!order) throw new Error('Order not found')
      if (!order.customer_email) throw new Error('Order has no customer email on file')
      if (['delivered', 'granted', 'cancelled'].includes(order.status)) {
        return {
          proposed: false,
          info: `Order ${order.order_number} is already ${order.status}; delay email not appropriate.`,
        }
      }
      return {
        proposed: true,
        kind: 'send_order_delay_email',
        payload: {
          orderId: order.id,
          orderNumber: order.order_number,
          customerEmail: order.customer_email,
          customerName: order.customer_name,
          delayDays: days,
          reason: reasonText,
        },
        confirmation: `Email ${order.customer_email} that order ${order.order_number} will be delayed by ${days} day${days === 1 ? '' : 's'}: "${reasonText}"?`,
      }
    },
  },
  {
    name: 'get_recent_products',
    description:
      'Top N most-recently-added active products by created_at DESC. Use for "newly added products" / "what is new" queries.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', default: 5, minimum: 1, maximum: 20 },
      },
    },
    mutating: false,
    handler: async ({ limit }) => {
      const lim = clamp(typeof limit === 'number' ? limit : 5, 1, 20)
      const rows = await queryMany(
        `SELECT p.id::text, p.name, p.slug, p.sku,
                COALESCE(NULLIF(${VARIANT_MIN_PRICE_SQL}, 0), p.base_price)::text AS price,
                p.short_description, p.stock_status, ${EFFECTIVE_STOCK_SQL}::int AS inventory_qty,
                b.name AS brand, c.name AS category, p.created_at
           FROM products p
           LEFT JOIN brands b ON b.id = p.brand_id
           LEFT JOIN categories c ON c.id = p.category_id
          WHERE p.is_active = TRUE
          ORDER BY p.created_at DESC
          LIMIT $1`,
        [lim]
      )
      return { products: rows, count: rows.length }
    },
  },
  {
    name: 'estimate_email_audience',
    description:
      'Count how many customers would receive a marketing email under a given audience filter, BEFORE proposing a blast. Always call this first so the admin sees the blast radius. Filters: "all_opted_in", "recent_buyers" (placed an order in the last 90 days), or "test_only" (single email).',
    inputSchema: {
      type: 'object',
      properties: {
        audience: { type: 'string', description: 'all_opted_in | recent_buyers | test_only' },
        testEmail: { type: 'string', description: 'Required when audience=test_only.' },
      },
      required: ['audience'],
    },
    mutating: false,
    handler: async ({ audience, testEmail }) => {
      const a = String(audience || '').toLowerCase()
      if (a === 'test_only') {
        const email = String(testEmail || '').trim()
        if (!email.includes('@')) throw new Error('testEmail must be a valid email when audience=test_only')
        return { audience: 'test_only', count: 1, sample: [email] }
      }
      if (a === 'all_opted_in') {
        const r = await queryOne<{ n: number }>(
          `SELECT COUNT(*)::int AS n FROM users
            WHERE email IS NOT NULL AND marketing_opt_out IS NOT TRUE`
        )
        return { audience: 'all_opted_in', count: r?.n || 0 }
      }
      if (a === 'recent_buyers') {
        const r = await queryOne<{ n: number }>(
          `SELECT COUNT(DISTINCT u.id)::int AS n
             FROM users u
             JOIN orders o ON o.user_id = u.id
            WHERE u.email IS NOT NULL AND u.marketing_opt_out IS NOT TRUE
              AND o.created_at > NOW() - INTERVAL '90 days'`
        )
        return { audience: 'recent_buyers', count: r?.n || 0 }
      }
      throw new Error('audience must be one of: all_opted_in, recent_buyers, test_only')
    },
  },
  {
    name: 'propose_product_announcement_email',
    description:
      'Propose a marketing-style email featuring a list of products to a chosen audience. The admin must approve before it sends. ALWAYS call estimate_email_audience first so the user sees the blast radius. Provide a short subject + intro line; the email template will render product cards. For audience=test_only, also pass testEmail.',
    inputSchema: {
      type: 'object',
      properties: {
        productIds: { type: 'array', description: 'UUIDs of products to feature (1-10).' },
        audience: { type: 'string', description: 'all_opted_in | recent_buyers | test_only' },
        testEmail: { type: 'string', description: 'Required when audience=test_only.' },
        subject: { type: 'string', description: 'Email subject line. Keep under 80 chars.' },
        intro: {
          type: 'string',
          description: 'One short sentence shown above the product cards. Keep under 240 chars.',
        },
      },
      required: ['productIds', 'audience', 'subject', 'intro'],
    },
    mutating: true,
    handler: async ({ productIds, audience, testEmail, subject, intro }) => {
      const ids = Array.isArray(productIds) ? productIds.map(String).filter(Boolean) : []
      if (ids.length < 1 || ids.length > 10) throw new Error('Provide 1-10 productIds')
      const audKey = String(audience || '').toLowerCase()
      if (!['all_opted_in', 'recent_buyers', 'test_only'].includes(audKey)) {
        throw new Error('audience must be all_opted_in, recent_buyers, or test_only')
      }
      const subj = String(subject || '').trim()
      const intr = String(intro || '').trim()
      if (!subj || subj.length > 80) throw new Error('subject required, max 80 chars')
      if (!intr || intr.length > 240) throw new Error('intro required, max 240 chars')
      if (/!\[[^\]]*\]\([^)]+\)/.test(intr)) {
        throw new Error(
          'intro must NOT contain markdown image syntax (![alt](url)) — products render automatically below the intro. Pass a one-sentence teaser only.'
        )
      }
      if (/\[[^\]]+\]\(https?:[^)]+\)/.test(intr)) {
        throw new Error(
          'intro must NOT contain markdown links — products auto-link to their PDP. Pass a one-sentence teaser only.'
        )
      }
      if (/<img\b|<table\b|<a\s+href=/i.test(intr)) {
        throw new Error('intro must be plain text. The email template renders the product cards section automatically.')
      }
      const products = await queryMany<{
        id: string
        name: string
        slug: string
        price: string
        short_description: string | null
      }>(
        `SELECT p.id::text, p.name, p.slug,
                COALESCE(NULLIF(${VARIANT_MIN_PRICE_SQL}, 0), p.base_price)::text AS price,
                p.short_description
           FROM products p WHERE p.id = ANY($1::uuid[]) AND p.is_active = TRUE`,
        [ids]
      )
      if (products.length !== ids.length) {
        return {
          proposed: false,
          info: `Only ${products.length} of ${ids.length} ids resolved to active products. Re-check the ids.`,
        }
      }
      let audCount = 0
      let testTo: string | null = null
      if (audKey === 'test_only') {
        const e = String(testEmail || '').trim()
        if (!e.includes('@')) throw new Error('testEmail required when audience=test_only')
        testTo = e
        audCount = 1
      } else if (audKey === 'all_opted_in') {
        const r = await queryOne<{ n: number }>(
          `SELECT COUNT(*)::int AS n FROM users
            WHERE email IS NOT NULL AND marketing_opt_out IS NOT TRUE`
        )
        audCount = r?.n || 0
      } else {
        const r = await queryOne<{ n: number }>(
          `SELECT COUNT(DISTINCT u.id)::int AS n
             FROM users u JOIN orders o ON o.user_id = u.id
            WHERE u.email IS NOT NULL AND u.marketing_opt_out IS NOT TRUE
              AND o.created_at > NOW() - INTERVAL '90 days'`
        )
        audCount = r?.n || 0
      }
      return {
        proposed: true,
        kind: 'send_product_announcement_email',
        payload: {
          productIds: products.map(p => p.id),
          productNames: products.map(p => p.name),
          audience: audKey,
          testEmail: testTo,
          subject: subj,
          intro: intr,
          audienceCount: audCount,
        },
        confirmation: `Send "${subj}" featuring ${products.length} product${products.length === 1 ? '' : 's'} to ${audCount} recipient${audCount === 1 ? '' : 's'} (${audKey === 'test_only' ? testTo : audKey})?`,
      }
    },
  },
  {
    name: 'describe_schema',
    description:
      'Read database schema. Returns the column list for a given table, or the full table list if no table is named. Use BEFORE writing run_sql_readonly queries against unfamiliar tables. Sensitive tables (admins, payment_methods, agent internals) are filtered out.',
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string', description: 'Table name. Omit to list all tables.' },
      },
    },
    mutating: false,
    handler: async ({ table }) => {
      const t = String(table || '').trim()
      if (!t) {
        const rows = await queryMany<{ table_name: string; n_cols: number }>(
          `SELECT t.table_name::text,
                  (SELECT COUNT(*)::int FROM information_schema.columns c
                    WHERE c.table_schema = 'public' AND c.table_name = t.table_name) AS n_cols
             FROM information_schema.tables t
            WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
              AND t.table_name NOT IN (${FORBIDDEN_TABLES.map((_, i) => `$${i + 1}`).join(',')})
            ORDER BY t.table_name`,
          FORBIDDEN_TABLES
        )
        return { tables: rows, count: rows.length }
      }
      if (!/^[a-z_][a-z0-9_]{0,63}$/i.test(t)) throw new Error('Invalid table name')
      if (FORBIDDEN_TABLES.includes(t.toLowerCase())) {
        return { error: `Table "${t}" is not accessible.` }
      }
      const cols = await queryMany<{
        column_name: string
        data_type: string
        is_nullable: string
        column_default: string | null
      }>(
        `SELECT column_name::text, data_type::text, is_nullable::text, column_default::text
           FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = $1
          ORDER BY ordinal_position`,
        [t]
      )
      const filtered = cols.filter(c => !FORBIDDEN_COLUMNS.includes(c.column_name.toLowerCase()))
      return { table: t, columns: filtered, hidden: cols.length - filtered.length }
    },
  },
  {
    name: 'list_repo_files',
    description:
      'List source files under a project-relative directory so you can find canonical helpers (queries, email templates, API contracts). Use this to discover what files exist BEFORE read_repo_file. Common useful directories: src/lib, src/lib/email-templates, src/app/api/(admin)/admin, database/schema. Forbidden: .env files, lib/jwt.ts, lib/auth*, lib/db.ts, anything matching password|secret|token|api_key.',
    inputSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: 'Project-relative directory, e.g. "src/lib" or "src/app/api/(admin)/admin"' },
        pattern: { type: 'string', description: 'Optional substring filter on file names' },
      },
      required: ['dir'],
    },
    mutating: false,
    handler: async ({ dir, pattern }) => {
      const fs = await import('node:fs/promises')
      const path = await import('node:path')
      const requested = String(dir || '')
        .trim()
        .replace(/^\/+/, '')
      if (!requested || requested.includes('..') || requested.startsWith('/')) {
        throw new Error('Invalid dir — must be project-relative')
      }
      const FORBIDDEN =
        /(^|\/)(\.env[^/]*|node_modules|\.git|\.next|lib\/(auth\/)?jwt\.ts|lib\/auth[^/]*|lib\/(shared\/)?db\.ts)(\/|$)|password|secret|token|api_key|access_key/i
      if (FORBIDDEN.test(requested)) throw new Error('Path is forbidden')
      const root = path.resolve(repoRoot(), requested)
      const projectRoot = path.resolve(repoRoot())
      if (!root.startsWith(projectRoot + path.sep) && root !== projectRoot) {
        throw new Error('Path escapes project root')
      }
      const filter = String(pattern || '').toLowerCase()
      const out: { path: string; size: number }[] = []
      async function walk(d: string, depth: number) {
        if (depth > 4 || out.length > 100) return
        let entries
        try {
          entries = await fs.readdir(d, { withFileTypes: true })
        } catch {
          return
        }
        for (const ent of entries) {
          if (out.length > 100) return
          const full = path.join(d, ent.name)
          const rel = path.relative(projectRoot, full).replace(/\\/g, '/')
          if (FORBIDDEN.test(rel)) continue
          if (ent.isDirectory()) {
            if (ent.name === 'node_modules' || ent.name === '.next' || ent.name === '.git') continue
            await walk(full, depth + 1)
          } else if (ent.isFile()) {
            if (filter && !ent.name.toLowerCase().includes(filter)) continue
            try {
              const stat = await fs.stat(full)
              out.push({ path: rel, size: stat.size })
            } catch {}
          }
        }
      }
      await walk(root, 0)
      out.sort((a, b) => a.path.localeCompare(b.path))
      return { files: out, count: out.length, truncated: out.length >= 100 }
    },
  },
  {
    name: 'read_repo_file',
    description:
      'Read a project source file to learn how something is implemented (canonical SQL fragments, email helpers, API contracts, business rules). Use this when you need to understand domain quirks before generating SQL or rendering output. Returns up to 8KB of content. Forbidden: .env*, lib/jwt.ts, lib/auth*, lib/db.ts, anything matching password|secret|token|api_key.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Project-relative file path, e.g. "src/lib/queries.ts"' },
        offset: { type: 'integer', description: 'Byte offset to start reading from (for files larger than 8KB)' },
      },
      required: ['path'],
    },
    mutating: false,
    handler: async ({ path: filePath, offset }) => {
      const fs = await import('node:fs/promises')
      const path = await import('node:path')
      const requested = String(filePath || '')
        .trim()
        .replace(/^\/+/, '')
      if (!requested || requested.includes('..') || requested.startsWith('/')) {
        throw new Error('Invalid path — must be project-relative')
      }
      const FORBIDDEN =
        /(^|\/)(\.env[^/]*|node_modules|\.git|\.next|lib\/(auth\/)?jwt\.ts|lib\/auth[^/]*|lib\/(shared\/)?db\.ts)(\/|$)|password|secret|token|api_key|access_key/i
      if (FORBIDDEN.test(requested)) throw new Error('File is forbidden')
      const projectRoot = path.resolve(repoRoot())
      const full = path.resolve(projectRoot, requested)
      if (!full.startsWith(projectRoot + path.sep)) throw new Error('Path escapes project root')
      const start = Math.max(0, typeof offset === 'number' ? offset : 0)
      const MAX = 8 * 1024
      try {
        const handle = await fs.open(full, 'r')
        try {
          const stat = await handle.stat()
          const buf = Buffer.alloc(Math.min(MAX, Math.max(0, stat.size - start)))
          const { bytesRead } = await handle.read(buf, 0, buf.length, start)
          const text = buf.subarray(0, bytesRead).toString('utf8')
          return {
            path: requested,
            size: stat.size,
            offset: start,
            bytesRead,
            content: text,
            truncated: start + bytesRead < stat.size,
          }
        } finally {
          await handle.close()
        }
      } catch (err: any) {
        if (err?.code === 'ENOENT') throw new Error(`File not found: ${requested}`)
        throw err
      }
    },
  },
  {
    name: 'list_admin_api_routes',
    description:
      'The real /api/admin/* routes of this store, from the API manifest bundled with the app. Without a filter: route groups with counts. With pathContains (a substring of the route path, e.g. "products/{id}/variants", "coupons", or a concrete path): each route\'s method, path, required scope, query parameter names and a compact body summary (field:type, * = required). Use it before call_admin_api and never guess a path; then describe_admin_api_route for the exact body.',
    inputSchema: {
      type: 'object',
      properties: {
        pathContains: { type: 'string', description: 'Substring of the route path (e.g. "brands", "orders/{id}", "variants/{variantId}/units").' },
        method: { type: 'string', description: 'Only routes with this HTTP method: GET, POST, PUT, PATCH or DELETE.' },
      },
    },
    mutating: false,
    handler: async ({ pathContains, method }) =>
      (await import('../api-routes')).listRoutes({ pathContains: String(pathContains || ''), method: String(method || '') }),
  },
  {
    name: 'describe_admin_api_route',
    description:
      'Full contract of an /api/admin/* route: path parameters, every query parameter and the JSON schema of its body (fields, types, enums, which are required). Pass the path as a template from list_admin_api_routes (/api/admin/products/{id}/variants/{variantId}/units) or a concrete path, and the method you mean to call. Build call_admin_api bodies from it, field for field.',
    inputSchema: {
      type: 'object',
      properties: {
        method: { type: 'string', description: 'GET, POST, PUT, PATCH or DELETE. Omit for every method of the path.' },
        path: { type: 'string', description: 'Route path starting with /api/admin/, a {param} template or a concrete path.' },
      },
      required: ['path'],
    },
    mutating: false,
    handler: async ({ method, path: routePath }) =>
      (await import('../api-routes')).describeRoutes(String(method || ''), String(routePath || '')),
  },
  {
    name: 'call_admin_api',
    description:
      "Call an /api/admin/* route as the current admin. GET/HEAD requests run immediately and return the response. POST/PUT/PATCH/DELETE requests are PROPOSED — they queue an admin_agent_action that the admin must approve before the call fires. Use this when an existing dedicated tool does not cover the user's ask. The method and path must be a real route (list_admin_api_routes, then describe_admin_api_route for its body): an unknown route or method is refused with the closest routes. A body missing a required field of a validated schema is refused; fields outside the schema are proposed with a warning (in `warnings` and on the card) — fix them unless you know the route reads them. Forbidden subpaths: /api/admin/agent/*, /api/admin/team*, /api/admin/admins*, /api/admin/auth*. Order status, payment, refund and cancel writes are refused: use propose_update_order_status, propose_set_payment_status, propose_mark_invoice_paid, propose_refund_order or propose_cancel_order. Body cap 16KB.",
    inputSchema: {
      type: 'object',
      properties: {
        method: { type: 'string', description: 'GET, HEAD, POST, PUT, PATCH, or DELETE' },
        path: {
          type: 'string',
          description: 'Absolute path starting with /api/admin/, e.g. /api/admin/quotations or /api/admin/orders/123',
        },
        body: {
          type: 'string',
          description: 'JSON-stringified request body (for POST/PUT/PATCH). Omit for GET/DELETE.',
        },
        queryString: {
          type: 'string',
          description: 'Query string fragment (e.g. "status=pending&limit=10"). Omit if not needed.',
        },
        skipBodyCheck: {
          type: 'boolean',
          description: "Propose even though the body was refused for the route's schema. Only when you know the route reads it this way (the schema can lag the code).",
        },
      },
      required: ['method', 'path'],
    },
    mutating: true,
    handler: async input => {
      const method = String(input.method || '')
        .trim()
        .toUpperCase()
      const rawPath = String(input.path || '').trim()
      const queryString = String(input.queryString || '').trim()
      const bodyStr = String(input.body || '').trim()

      if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        throw new Error(`Unsupported method: ${method}`)
      }
      if (!rawPath.startsWith('/api/admin/')) {
        throw new Error('Path must start with /api/admin/')
      }
      const api = await import('../api-routes')
      if (api.FORBIDDEN_PATH_RE.test(rawPath)) {
        throw new Error('Path is not accessible to the agent (forbidden subpath)')
      }
      if (rawPath.includes('..') || rawPath.includes('://')) {
        throw new Error('Path is malformed')
      }
      const dedicated = dedicatedOrderTool(method, rawPath, bodyStr || null)
      if (dedicated) {
        throw new Error(`Order status, payment, refund and cancel changes go through ${dedicated}, which applies the order rules. Use that tool instead.`)
      }
      // A guessed route never reaches an approval card.
      const match = api.resolveRoute(method, rawPath)
      if (!match.ok) {
        throw new Error(
          `${match.error} Nothing was proposed. Closest routes: ${match.closest.join('; ')}. Pick one with list_admin_api_routes / describe_admin_api_route and call again.`
        )
      }
      if (bodyStr.length > 16 * 1024) throw new Error('Body too large (max 16KB)')
      let body: unknown = null
      if (bodyStr) {
        try {
          body = JSON.parse(bodyStr)
        } catch {
          throw new Error('body must be valid JSON')
        }
      }

      const fullPath = queryString ? `${rawPath}?${queryString}` : rawPath
      const isRead = method === 'GET' || method === 'HEAD'
      const route = `${match.route.method} ${match.route.path}`
      const check = isRead ? null : api.checkBody(match.route, body)
      if (check?.error && !input.skipBodyCheck) {
        throw new Error(`${check.error} Nothing was proposed. Check describe_admin_api_route and call again with a matching body.`)
      }
      const warnings = [check?.error, check?.warning].filter((w): w is string => !!w)

      if (isRead) {
        return {
          proposed: false,
          executeImmediate: true,
          method,
          path: fullPath,
          marker: '__call_admin_api_immediate__',
        }
      }

      return {
        proposed: true,
        kind: 'call_admin_api',
        payload: { method, path: fullPath, body: bodyStr || null },
        route,
        ...(warnings.length ? { warnings } : {}),
        confirmation: `${method} ${fullPath}${bodyStr ? ` with body (${bodyStr.length} bytes)` : ''} — admin must approve before the call fires.${
          warnings.length ? ` Check: ${warnings.join(' ').slice(0, 300)}` : ''
        }`,
      }
    },
  },
  ...ORDER_TOOLS,
  ...SALES_TOOLS,
  ...MARKETING_TOOLS,
  ...CATALOG_TOOLS,
  ...CONTROLS_TOOLS,
  ...CUSTOMER_OPS_TOOLS,
  ...ENQUIRY_TOOLS,
  ...TASK_TOOLS,
  ...OPERATIONS_TOOLS,
  ...GOOGLE_ADS_TOOLS,
]

export function getTool(name: string): ToolDef | null {
  return TOOLS.find(t => t.name === name) || null
}
