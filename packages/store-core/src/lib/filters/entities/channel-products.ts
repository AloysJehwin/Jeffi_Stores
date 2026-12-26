import { splitFilterValues, type Clauses, type FilterCtx, type FilterEntity, type FilterQuery } from '@jeffi/list-filters'
import { listedSql } from '@/lib/channels/product-choice'
import { PRODUCT_CHANNELS, PRODUCT_STATES, productChannel, type ProductChannel, type ProductState } from '@/lib/channels/product-channels'
import { SELLABLE, someListedSql, standingSql } from '@/lib/channels/product-state'
import { channelProductsKey } from '../fields/channel-products'
import { PRODUCTS_ENTITY } from './products'

// The products of each sales channel: the product list with its filters, search, sort and export, and on top whether the
// store lists a product there and what became of it. A product is in a state when something of it that is listed is.

const THERE = ['live', 'sent', 'problem'] as const
const products = PRODUCTS_ENTITY.custom!

const statesOf = (q: FilterQuery) => splitFilterValues(q.state, { commas: true }).filter((s): s is ProductState => (PRODUCT_STATES as readonly string[]).includes(s))

/** What isn't there yet is one question in SQL; which of it can go and which can't takes the channel's own checks. */
const oneWaiting = (states: ProductState[]) => {
  const waiting = states.filter(s => s === 'not_sent' || s === 'blocked')
  return waiting.length === 1 ? (waiting[0] as 'not_sent' | 'blocked') : null
}

function clauses(channel: ProductChannel, q: FilterQuery, startIdx: number, ctx?: FilterCtx): Clauses {
  const base = products.clauses(q, startIdx)
  const conditions = [...base.conditions]
  const params = [...base.params]
  let i = base.nextIdx
  if (q.listed) conditions.push(q.listed === 'true' ? listedSql(channel) : `NOT ${listedSql(channel)}`)
  const states = productChannel(channel).silent ? [] : statesOf(q)
  if (states.length) {
    const any: string[] = []
    const there = THERE.filter(s => states.includes(s))
    if (there.length) any.push(someListedSql(channel, u => `${u.state} IN (${there.map(s => `'${s}'`).join(', ')})`))
    if (states.includes('not_sent') || states.includes('blocked')) {
      const missing = someListedSql(channel, u => `${u.state} IS NULL`)
      const ids = oneWaiting(states) && ctx?.waiting
      if (ids) params.push(ids)
      any.push(ids ? `(p.id = ANY($${i++}::uuid[]) AND ${missing})` : missing)
    }
    conditions.push(`(${any.join(' OR ')})`)
  }
  return { conditions, params, nextIdx: i }
}

function entity(channel: ProductChannel): FilterEntity {
  const { name, readScope, silent } = productChannel(channel)
  const standing = (field: string) => `(SELECT s.${field} FROM ${standingSql(channel)} s)`
  return {
    ...PRODUCTS_ENTITY,
    key: channelProductsKey(channel),
    scope: readScope,
    alsoScopes: [PRODUCTS_ENTITY.scope],
    base: SELLABLE,
    context: async q => {
      const one = silent ? null : oneWaiting(statesOf(q))
      if (!one) return {}
      const { waitingProducts } = await import('@/lib/channels/product-ready')
      return { waiting: (await waitingProducts(channel))[one] }
    },
    custom: {
      ...products,
      normalize(sp) {
        const q = products.normalize(sp)
        const listed = sp.get('listed')
        if (listed === 'true' || listed === 'false') q.listed = listed
        const states = statesOf({ state: sp.get('state') ?? '' })
        if (states.length) q.state = states.join('|')
        return q
      },
      clauses: (q, startIdx, ctx) => clauses(channel, q, startIdx, ctx),
    },
    export: {
      ...PRODUCTS_ENTITY.export!,
      columns: [
        ...PRODUCTS_ENTITY.export!.columns,
        { key: 'listed', label: `On ${name}`, sql: listedSql(channel) },
        { key: 'units', label: 'Options', sql: standing('units') },
        { key: 'units_listed', label: `Options on ${name}`, sql: standing('listed') },
        ...(silent
          ? []
          : [
              {
                key: 'state',
                label: `State on ${name}`,
                sql: `(SELECT NULLIF(concat_ws(', ', CASE WHEN s.live > 0 THEN 'Live' END, CASE WHEN s.sent > 0 THEN 'Sent' END,
                  CASE WHEN s.problem > 0 THEN 'Problem' END, CASE WHEN s.missing > 0 THEN 'Not sent' END), '') FROM ${standingSql(channel)} s)`,
              },
              { key: 'problem', label: 'Problem', sql: standing('reason') },
            ]),
      ],
    },
  }
}

export const CHANNEL_PRODUCT_ENTITIES: Record<string, FilterEntity> = Object.fromEntries(PRODUCT_CHANNELS.map(c => [channelProductsKey(c), entity(c)]))

export const channelProductsEntity = (channel: ProductChannel): FilterEntity => CHANNEL_PRODUCT_ENTITIES[channelProductsKey(channel)]
