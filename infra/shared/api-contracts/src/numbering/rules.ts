import type { BlockType, Fact, NumberKind, Separator } from './types'

// The strictest place each kind of number goes sets its length and characters (the limits table is in the
// number-formats report). An order number travels to couriers as `<number>-<13-digit time>` and as `RVP-…` for a
// pickup, under Shiprocket's 50; a support ticket's column is 24; an Indian invoice is at most 16 (GST rule 46).
export interface KindRule {
  max: number
  facts: readonly Fact[]
  separators: readonly Separator[]
  blocks: readonly BlockType[]
  /** Consecutive within the financial year: a running number, no random ending, no time. */
  consecutive: boolean
  /** Where the uniqueness check looks. Fixed here, never from input. */
  table: string
  column: string
}

const DATES: BlockType[] = ['date', 'year', 'month', 'day', 'week', 'fy']
const ALL: BlockType[] = ['text', ...DATES, 'time', 'counter', 'fact']

const rule = (r: Partial<KindRule> & Pick<KindRule, 'table' | 'column'>): KindRule => ({
  max: 30,
  facts: [],
  separators: ['-', '/', '_', ''],
  blocks: ALL,
  consecutive: false,
  ...r,
})

export const KIND_RULES: Record<NumberKind, KindRule> = {
  order: rule({
    table: 'orders',
    column: 'order_number',
    facts: ['channel', 'payment', 'region', 'customer', 'items'],
    separators: ['-', '_', ''],
  }),
  invoice: rule({
    table: 'invoices',
    column: 'invoice_number',
    separators: ['/', '-', ''],
    blocks: ['text', 'year', 'month', 'fy', 'counter'],
    consecutive: true,
  }),
  cash_sale: rule({ table: 'cash_sales', column: 'sale_number', facts: ['payment', 'items'] }),
  quotation: rule({ table: 'quotations', column: 'quote_number', facts: ['customer'] }),
  purchase_order: rule({ table: 'purchase_orders', column: 'po_number', facts: ['supplier'] }),
  // The warehouse is known when an entry is made only for goods receipts: orders get theirs later.
  grn: rule({ table: 'grns', column: 'grn_number', facts: ['supplier', 'warehouse'] }),
  expense: rule({ table: 'expenses', column: 'expense_number' }),
  rfq: rule({ table: 'business_rfqs', column: 'rfq_number' }),
  ticket: rule({ table: 'support_sessions', column: 'ticket_number', max: 24, facts: ['channel'], separators: ['-', '_', ''] }),
}

/** An Indian invoice: 16 characters, letters, digits, - and /, not starting with 0, - or / (GST rule 46, e-invoice DocDtls.No). */
export const INDIA_INVOICE_MAX = 16

export function kindRule(kind: NumberKind, isIndia: boolean): KindRule {
  const r = KIND_RULES[kind]
  return kind === 'invoice' && isIndia ? { ...r, max: INDIA_INVOICE_MAX } : r
}

/** Values the channel fact takes per kind (marketplaces are added by the caller from the store's channels). */
export const CHANNEL_VALUES: Partial<Record<NumberKind, readonly string[]>> = {
  order: ['online', 'app', 'counter', 'business', 'whatsapp', 'marketplace'],
  ticket: ['online', 'app', 'whatsapp', 'email'],
}

export const FACT_VALUES: Record<'payment' | 'customer', readonly string[]> = {
  payment: ['prepaid', 'cod', 'credit'],
  customer: ['retail', 'business', 'guest'],
}
