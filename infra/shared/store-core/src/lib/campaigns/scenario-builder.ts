// Scenario filters: a structured audience and product pick that compiles to the same SQL the AI writes, within
// sql-safety's rules (allowlisted tables, $1/$2/$3, cooldown clause, LIMIT $3). Values are inlined as literals only
// after normalizeScenarioSpec has checked them. Client-safe (no DB).

import {
  normalizeScenarioSpec,
  type Condition, type DateRule, type NumberRule, type ProductSpec, type TimeUnit,
} from './scenario-spec'
import { DEFAULT_CURRENCY, TIME_ZONE, formatMoney } from '@jeffi/i18n'

export * from './scenario-spec'

// Saved scenario SQL names India's zone: it runs as the scenario reader role, which can't read site_settings for
// store_tz(). The custom runner puts a store abroad on its own clock with onStoreClock.
const TZ = `'${TIME_ZONE}'`
const IANA_ZONE = /^(?:UTC|[A-Za-z]+(?:\/[A-Za-z0-9_+-]+)+)$/
/** The scenario's SQL on the store's own clock. The zone comes from the store's settings and must be an IANA name. */
export function onStoreClock(sql: string, timeZone: string | null | undefined): string {
  return !timeZone || timeZone === TIME_ZONE || !IANA_ZONE.test(timeZone) ? sql : sql.split(TZ).join(`'${timeZone}'`)
}
// Spellings seen in saved addresses, matched alongside the canonical name.
const STATE_ALIASES: Record<string, string[]> = { Chhattisgarh: ['chattisgarh'], Odisha: ['orissa'], Puducherry: ['pondicherry'], Delhi: ['new delhi', 'nct of delhi'] }

// ── compiling to SQL ──

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`
const inList = (vals: string[]) => vals.map(lit).join(', ')
const money = (n: number) => String(Math.round(n * 100) / 100)
const ago = (n: number, unit: TimeUnit = 'days') => `NOW() - INTERVAL '${Math.round(n)} ${unit}'`
const PAID = `o.payment_status IN ('paid', 'cod_collected') AND o.status NOT IN ('cancelled', 'draft')`
const sinceSql = (col: string, days?: number) => (days ? ` AND ${col} > ${ago(days)}` : '')
const today = (fmt: string) => `to_char(NOW() AT TIME ZONE ${TZ}, '${fmt}')`

function numSql(r: NumberRule, fmt: (n: number) => string = money): string {
  return r.op === 'between' ? `BETWEEN ${fmt(r.min)} AND ${fmt(r.max)}` : `${r.op === 'gte' ? '>=' : r.op === 'lte' ? '<=' : '='} ${fmt(r.n)}`
}

function dateSql(col: string, r: DateRule): string {
  switch (r.op) {
    case 'in_last': return `${col} > ${ago(r.n, r.unit)}`
    case 'more_than_ago': return `${col} < ${ago(r.n, r.unit)}`
    case 'between': return `(${col} AT TIME ZONE ${TZ})::date BETWEEN ${lit(r.from)}::date AND ${lit(r.to)}::date`
    case 'never': return `${col} IS NULL`
    case 'anniversary': return `to_char(${col} AT TIME ZONE ${TZ}, 'MM-DD') = ${today('MM-DD')} AND ${col} < ${ago(300)}`
  }
}

const exists = (from: string, where: string) => `EXISTS (SELECT 1 FROM ${from} WHERE ${where})`
const ordersOf = (extra = '') => `o.user_id = u.id AND ${PAID}${extra}`

function conditionSql(c: Condition): string | null {
  switch (c.field) {
    case 'signed_up': return dateSql('u.created_at', c.date)
    case 'last_login': return dateSql('u.last_login', c.date)
    case 'last_order': case 'first_order': {
      if (c.date.op === 'never') return `NOT ${exists('orders o', ordersOf())}`
      return dateSql(`(SELECT ${c.field === 'last_order' ? 'MAX' : 'MIN'}(o.created_at) FROM orders o WHERE ${ordersOf()})`, c.date)
    }
    case 'birthday': {
      const dob = `to_char(u.date_of_birth, 'MM-DD')`
      if (c.when === 'known') return 'u.date_of_birth IS NOT NULL'
      if (c.when === 'today') return `${dob} = ${today('MM-DD')}`
      if (c.when === 'month') return `to_char(u.date_of_birth, 'MM') = '${String(c.month ?? 1).padStart(2, '0')}'`
      const end = `to_char(NOW() AT TIME ZONE ${TZ} + INTERVAL '${c.n ?? 7} days', 'MM-DD')`
      const start = today('MM-DD')
      return `u.date_of_birth IS NOT NULL AND (${dob} BETWEEN ${start} AND ${end} OR (${end} < ${start} AND (${dob} >= ${start} OR ${dob} <= ${end})))`
    }
    case 'signup_method': return c.values.length ? `u.auth_provider IN (${inList(c.values)})` : null
    case 'account_type': return c.values.length ? `u.user_type IN (${inList(c.values)})` : null
    case 'customer_type': return c.values.length ? exists('customer_profiles cp', `cp.user_id = u.id AND cp.customer_type IN (${inList(c.values)})`) : null
    case 'churn_risk': return c.values.length ? exists('customer_health h', `h.user_id = u.id AND h.churn_risk IN (${inList(c.values)})`) : null
    case 'phone_verified': return c.value ? 'u.phone_verified = TRUE' : 'COALESCE(u.phone_verified, FALSE) = FALSE'
    case 'location': {
      const parts: string[] = []
      if (c.states?.length) {
        const names = c.states.flatMap(s => [s.toLowerCase(), ...(STATE_ALIASES[s] ?? [])])
        parts.push(`lower(trim(a.state)) IN (${inList(names)})`)
      }
      if (c.city) parts.push(`lower(trim(a.city)) = ${lit(c.city.toLowerCase())}`)
      if (c.pincodePrefix) parts.push(`a.postal_code LIKE '${c.pincodePrefix}%'`)
      if (c.postcodePrefix) parts.push(`regexp_replace(upper(a.postal_code), '[^A-Z0-9]', '', 'g') LIKE ${lit(`${c.postcodePrefix}%`)}`)
      return parts.length ? exists('addresses a', `a.user_id = u.id AND ${parts.join(' AND ')}`) : null
    }
    case 'order_count': return `(SELECT COUNT(*) FROM orders o WHERE ${ordersOf(sinceSql('o.created_at', c.within))}) ${numSql(c.num, n => String(Math.round(n)))}`
    case 'total_spent': return `COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE ${ordersOf(sinceSql('o.created_at', c.within))}), 0) ${numSql(c.num)}`
    case 'avg_order_value': return `(SELECT AVG(o.total_amount) FROM orders o WHERE ${ordersOf(sinceSql('o.created_at', c.within))}) ${numSql(c.num)}`
    case 'delivered': return exists('orders o', `o.user_id = u.id AND o.delivered_at > ${ago(c.maxDays)} AND o.delivered_at <= ${ago(c.minDays)}`)
    case 'order_status': case 'payment_status': case 'order_source': {
      if (!c.values.length) return null
      const col = c.field === 'order_status' ? 'o.status' : c.field === 'payment_status' ? 'o.payment_status' : 'o.source'
      return exists('orders o', `o.user_id = u.id AND ${col} IN (${inList(c.values)})${sinceSql('o.created_at', c.within)}`)
    }
    case 'bought_products': case 'bought_category': case 'bought_brand': {
      if (!c.ids.length) return null
      const match = c.field === 'bought_products' ? `oi.product_id IN (${inList(c.ids)})` : `p.${c.field === 'bought_category' ? 'category_id' : 'brand_id'} IN (${inList(c.ids)})`
      const from = c.field === 'bought_products' ? 'orders o JOIN order_items oi ON oi.order_id = o.id' : 'orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id'
      return exists(from, `${ordersOf(sinceSql('o.created_at', c.within))} AND ${match}`)
    }
    case 'cart': {
      const open = `c.user_id = u.id AND c.saved_for_later = FALSE`
      const parts = [exists('cart_items c', open)]
      if (c.idleHours) parts.push(`(SELECT MAX(c.updated_at) FROM cart_items c WHERE ${open}) < ${ago(c.idleHours, 'hours')}`)
      if (c.minValue) parts.push(`(SELECT COALESCE(SUM(c.quantity * c.price_at_addition), 0) FROM cart_items c WHERE ${open}) >= ${money(c.minValue)}`)
      if (c.minItems) parts.push(`(SELECT COUNT(*) FROM cart_items c WHERE ${open}) >= ${c.minItems}`)
      if (c.categoryIds?.length) parts.push(exists('cart_items c JOIN products p ON p.id = c.product_id', `${open} AND p.category_id IN (${inList(c.categoryIds)})`))
      return parts.join(' AND ')
    }
    case 'wishlist': {
      const parts = [exists('wishlist_items w', 'w.user_id = u.id')]
      if (c.minItems && c.minItems > 1) parts.push(`(SELECT COUNT(*) FROM wishlist_items w WHERE w.user_id = u.id) >= ${c.minItems}`)
      const joined = 'wishlist_items w JOIN products p ON p.id = w.product_id'
      if (c.priceDropPct) parts.push(exists(joined, `w.user_id = u.id AND p.is_active = TRUE AND w.snapshot_price > 0 AND p.base_price <= w.snapshot_price * ${(1 - c.priceDropPct / 100).toFixed(4)}`))
      if (c.backInStock) parts.push(exists(joined, 'w.user_id = u.id AND p.is_active = TRUE AND w.snapshot_in_stock = FALSE AND p.inventory_quantity > 0'))
      return parts.join(' AND ')
    }
    case 'reviews': {
      const rating = `${c.minRating ? ` AND r.rating >= ${c.minRating}` : ''}${c.maxRating ? ` AND r.rating <= ${c.maxRating}` : ''}`
      return `(SELECT COUNT(*) FROM product_reviews r WHERE r.user_id = u.id${rating}${sinceSql('r.created_at', c.within)}) ${numSql(c.num, n => String(Math.round(n)))}`
    }
    case 'email_activity': {
      const col = { received: 'em.sent_at', opened: 'em.opened_at', clicked: 'em.clicked_at', converted: 'em.converted_at' }[c.action]
      const kinds = c.kinds?.length ? ` AND em.campaign_kind IN (${inList(c.kinds)})` : ''
      const channel = c.channel ? ` AND em.channel = ${lit(c.channel)}` : ''
      return exists('email_campaigns_sent em', `em.user_id = u.id AND ${col} > ${ago(c.within)}${kinds}${channel}`)
    }
    case 'health_score': return exists('customer_health h', `h.user_id = u.id AND h.${c.metric} ${numSql(c.num, n => String(Math.round(n)))}`)
  }
}

/** A condition's SQL, or null while it is incomplete (an empty pick list). */
export function compileCondition(c: Condition): string | null {
  const sql = conditionSql(c)
  if (!sql) return null
  // NULL (no orders, no login) counts as false, so "is not" includes those customers.
  return c.negate ? `NOT COALESCE((${sql}), FALSE)` : `COALESCE((${sql}), FALSE)`
}

export interface CompiledScenario { sql: string; productSql: string | null; summary: string; conditionCount: number; incomplete: number }

export function compileScenarioSpec(input: unknown, currency?: string): CompiledScenario {
  const spec = normalizeScenarioSpec(input)
  let conditionCount = 0
  let incomplete = 0
  const groups: string[] = []
  for (const g of spec.groups) {
    const parts: string[] = []
    for (const c of g.conditions) {
      const sql = compileCondition(c)
      if (sql) parts.push(sql)
      else incomplete++
    }
    conditionCount += parts.length
    if (parts.length) groups.push(parts.length === 1 ? parts[0] : `(\n    ${parts.join(g.match === 'any' ? '\n    OR ' : '\n    AND ')}\n  )`)
  }
  const sql = [
    'SELECT u.id FROM users u',
    'WHERE u.is_active = TRUE',
    '  AND u.is_guest = FALSE',
    '  AND u.marketing_opt_out = FALSE',
    '  AND u.email IS NOT NULL',
    '  AND u.deleted_at IS NULL',
    ...groups.map(g => `  AND ${g}`),
    `  AND NOT EXISTS (SELECT 1 FROM email_campaigns_sent ecs WHERE ecs.campaign_kind = $1 AND ecs.user_id = u.id AND ecs.sent_at > NOW() - ($2 || ' days')::interval)`,
    'LIMIT $3',
  ].join('\n')
  return { sql, productSql: spec.products ? compileProducts(spec.products) : null, summary: describeScenarioSpec(spec, currency), conditionCount, incomplete }
}

// What the shop asks: a product with options has no price of its own. Sub-options aren't in scenario-tables.json.
const lowestOption = (col: 'price' | 'mrp') => `(SELECT MIN(NULLIF(v.${col}, 0)) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = TRUE)`
export const SCENARIO_PRICE_SQL = `COALESCE(CASE WHEN p.has_variants THEN ${lowestOption('price')} END, p.base_price)`
const MRP = `COALESCE(NULLIF(p.mrp, 0), CASE WHEN p.has_variants THEN ${lowestOption('mrp')} END)`

const IMAGE = '(SELECT image_url FROM product_images WHERE product_id = p.id ORDER BY display_order ASC LIMIT 1) AS image_url'

export function compileProducts(p: ProductSpec): string {
  const where = ['p.is_active = TRUE']
  if (p.pick === 'featured') where.push('p.is_featured = TRUE')
  if (p.pick === 'on_sale') where.push(`${MRP} > ${SCENARIO_PRICE_SQL}`)
  if (p.pick === 'selected') where.push(p.ids?.length ? `p.id IN (${inList(p.ids)})` : 'FALSE')
  if (p.categoryIds?.length) where.push(`p.category_id IN (${inList(p.categoryIds)})`)
  if (p.brandIds?.length) where.push(`p.brand_id IN (${inList(p.brandIds)})`)
  if (p.minPrice) where.push(`${SCENARIO_PRICE_SQL} >= ${money(p.minPrice)}`)
  if (p.maxPrice) where.push(`${SCENARIO_PRICE_SQL} <= ${money(p.maxPrice)}`)
  if (p.inStockOnly) where.push('p.inventory_quantity > 0')
  const order = {
    featured: 'p.created_at DESC',
    newest: 'p.created_at DESC',
    bestsellers: `(SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.product_id = p.id AND ${PAID} AND o.created_at > ${ago(p.bestsellerDays ?? 30)}) DESC, p.sales_count DESC NULLS LAST`,
    trending: 'p.views_count DESC NULLS LAST, p.created_at DESC',
    on_sale: `(${MRP} - ${SCENARIO_PRICE_SQL}) / ${MRP} DESC`,
    top_rated: '(SELECT AVG(r.rating) FROM product_reviews r WHERE r.product_id = p.id AND r.is_approved = TRUE) DESC NULLS LAST, p.created_at DESC',
    selected: 'p.name ASC',
  }[p.pick]
  return [
    `SELECT p.id::text AS product_id, p.name AS name, p.slug AS slug, ${IMAGE}, ${SCENARIO_PRICE_SQL}::float AS price`,
    'FROM products p',
    `WHERE ${where.join(' AND ')}`,
    `ORDER BY ${order}`,
    `LIMIT ${p.limit}`,
  ].join('\n')
}

// ── plain-English summary (saved as the scenario's prompt; the UI shows translated rows) ──

// India's summary keeps whole rupees; a store abroad words amounts in its own currency.
const rupees = (n: number, currency?: string) =>
  currency && currency !== DEFAULT_CURRENCY ? formatMoney(n, { currency }) : `₹${Math.round(n).toLocaleString('en-IN')}`
const span = (n: number, unit: TimeUnit = 'days') => `${n} ${n === 1 ? unit.slice(0, -1) : unit}`
const names = (ids: string[], labels?: string[]) => (labels?.length === ids.length ? labels.join(', ') : `${ids.length} selected`)
const inWindow = (d?: number) => (d ? ` in the last ${span(d)}` : '')
const words = (vals: string[]) => vals.map(v => v.replace(/_/g, ' ')).join(' or ')

function numWords(r: NumberRule, f: (n: number) => string = n => String(n)): string {
  if (r.op === 'between') return `between ${f(r.min)} and ${f(r.max)}`
  return `${r.op === 'gte' ? 'at least' : r.op === 'lte' ? 'at most' : 'exactly'} ${f(r.n)}`
}

function dateWords(what: string, r: DateRule): string {
  switch (r.op) {
    case 'in_last': return `${what} in the last ${span(r.n, r.unit)}`
    case 'more_than_ago': return `${what} more than ${span(r.n, r.unit)} ago`
    case 'between': return `${what} between ${r.from} and ${r.to}`
    case 'never': return `never ${what}`
    case 'anniversary': return `${what} on this day in an earlier year`
  }
}

export function describeCondition(c: Condition, currency?: string): string {
  const cash = (n: number) => rupees(n, currency)
  const s = ((): string => {
    switch (c.field) {
      case 'signed_up': return dateWords('signed up', c.date)
      case 'last_login': return dateWords('logged in', c.date)
      case 'last_order': return c.date.op === 'never' ? 'never ordered' : dateWords('last ordered', c.date)
      case 'first_order': return c.date.op === 'never' ? 'never ordered' : dateWords('first ordered', c.date)
      case 'birthday': return c.when === 'today' ? 'have a birthday today' : c.when === 'month' ? `have a birthday in month ${c.month}` : c.when === 'known' ? 'have a known birthday' : `have a birthday in the next ${span(c.n ?? 7)}`
      case 'signup_method': return `signed up with ${words(c.values)}`
      case 'account_type': return `have a ${words(c.values)} account`
      case 'customer_type': return `are ${words(c.values)} customers`
      case 'churn_risk': return `have ${words(c.values)} churn risk`
      case 'phone_verified': return c.value ? 'have a verified phone' : 'have no verified phone'
      case 'location': return `have an address in ${[c.states?.join(' or '), c.city, c.pincodePrefix && `pincode ${c.pincodePrefix}…`, c.postcodePrefix && `postcode ${c.postcodePrefix}…`].filter(Boolean).join(', ') || 'any place'}`
      case 'order_count': return `placed ${numWords(c.num)} paid orders${inWindow(c.within)}`
      case 'total_spent': return `spent ${numWords(c.num, cash)}${inWindow(c.within)}`
      case 'avg_order_value': return `have an average order of ${numWords(c.num, cash)}${inWindow(c.within)}`
      case 'delivered': return `had an order delivered ${c.minDays}–${c.maxDays} days ago`
      case 'order_status': return `have an order that is ${words(c.values)}${inWindow(c.within)}`
      case 'payment_status': return `have an order with payment ${words(c.values)}${inWindow(c.within)}`
      case 'order_source': return `ordered through ${words(c.values)}${inWindow(c.within)}`
      case 'bought_products': return `bought ${names(c.ids, c.names)}${inWindow(c.within)}`
      case 'bought_category': return `bought from ${names(c.ids, c.names)}${inWindow(c.within)}`
      case 'bought_brand': return `bought ${names(c.ids, c.names)} brand${inWindow(c.within)}`
      case 'cart': return ['have items in the cart', c.idleHours && `untouched for ${span(c.idleHours, 'hours')}`, c.minValue && `worth at least ${cash(c.minValue)}`, c.minItems && `with at least ${c.minItems} items`, c.categoryIds?.length && `from ${names(c.categoryIds, c.categoryNames)}`].filter(Boolean).join(', ')
      case 'wishlist': return ['have a wishlist', c.minItems && c.minItems > 1 && `of at least ${c.minItems} items`, c.priceDropPct && `with an item ${c.priceDropPct}% cheaper than when saved`, c.backInStock && 'with an item back in stock'].filter(Boolean).join(', ')
      case 'reviews': return `wrote ${numWords(c.num)} reviews${c.minRating ? ` rated ${c.minRating}+` : ''}${c.maxRating ? ` rated ${c.maxRating} or lower` : ''}${inWindow(c.within)}`
      case 'email_activity': return `${c.action} ${c.kinds?.length ? `the ${c.kinds.join(' or ')} campaign` : 'a campaign'}${c.channel ? ` on ${c.channel}` : ''} in the last ${span(c.within)}`
      case 'health_score': return `have a ${c.metric.replace(/_/g, ' ')} of ${numWords(c.num)}`
    }
  })()
  return c.negate ? `not (${s})` : s
}

const PICK_WORDS: Record<ProductSpec['pick'], string> = {
  featured: 'featured products', newest: 'newest products', bestsellers: 'bestsellers', trending: 'most viewed products',
  on_sale: 'biggest discounts', top_rated: 'top-rated products', selected: 'chosen products',
}

export function describeScenarioSpec(input: unknown, currency?: string): string {
  const spec = normalizeScenarioSpec(input)
  const groups = spec.groups
    .map(g => g.conditions.filter(c => conditionSql(c)).map(c => describeCondition(c, currency)))
    .filter(g => g.length)
    .map((g, i, all) => {
      const joined = g.join(spec.groups[i]?.match === 'any' ? ' or ' : ' and ')
      return all.length > 1 && g.length > 1 ? `(${joined})` : joined
    })
  const who = groups.length ? `Customers who ${groups.join(', and ')}.` : 'Every customer who accepts marketing.'
  if (!spec.products) return who
  const p = spec.products
  const filters = [
    p.categoryIds?.length && `in ${names(p.categoryIds, p.categoryNames)}`,
    p.brandIds?.length && `from ${names(p.brandIds, p.brandNames)}`,
    p.minPrice && `from ${rupees(p.minPrice, currency)}`,
    p.maxPrice && `up to ${rupees(p.maxPrice, currency)}`,
    p.inStockOnly && 'in stock',
  ].filter(Boolean)
  const which = p.pick === 'selected' ? names(p.ids ?? [], p.names) : `${p.limit} ${PICK_WORDS[p.pick]}${p.pick === 'bestsellers' ? ` of the last ${span(p.bestsellerDays ?? 30)}` : ''}`
  return `${who} The email shows ${which}${filters.length ? ` ${filters.join(', ')}` : ''}.`
}
