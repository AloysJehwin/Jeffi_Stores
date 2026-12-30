import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { explainNumber, readNumberSettings, type NumberKind } from '@jeffi/api-contracts'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne } from '@/lib/shared/db'
import { numberDb } from '@/lib/numbering/entry-number'

// "What does this number say?": the parts of a typed number, and the entry it names when the admin may read it.

interface Lookup {
  kind: NumberKind
  scope: string
  sql: string
  href: (row: { id: string; ref?: string | null }) => string | null
}

const LOOKUPS: Lookup[] = [
  { kind: 'order', scope: 'orders:read', sql: `SELECT id FROM orders WHERE order_number = $1`, href: r => `/admin/orders/${r.id}/view` },
  { kind: 'invoice', scope: 'orders:read', sql: `SELECT id FROM orders WHERE invoice_number = $1`, href: r => `/admin/orders/${r.id}/view` },
  { kind: 'invoice', scope: 'invoices:read', sql: `SELECT id FROM cash_sales WHERE invoice_number = $1`, href: r => `/admin/cash-sale/${r.id}` },
  { kind: 'cash_sale', scope: 'invoices:read', sql: `SELECT id FROM cash_sales WHERE sale_number = $1`, href: r => `/admin/cash-sale/${r.id}` },
  { kind: 'quotation', scope: 'quotations:read', sql: `SELECT id FROM quotations WHERE quote_number = $1`, href: r => `/admin/quotations/${r.id}` },
  { kind: 'purchase_order', scope: 'inventory:read', sql: `SELECT id FROM purchase_orders WHERE po_number = $1`, href: r => `/admin/purchase-orders?tab=orders&po=${r.id}` },
  { kind: 'grn', scope: 'inventory:read', sql: `SELECT id, po_id::text AS ref FROM grns WHERE grn_number = $1`, href: r => (r.ref ? `/admin/purchase-orders?tab=orders&po=${r.ref}` : null) },
  { kind: 'expense', scope: 'financial:read', sql: `SELECT id FROM expenses WHERE expense_number = $1`, href: () => `/admin/financial?tab=payables` },
  { kind: 'rfq', scope: 'business_rfqs:read', sql: `SELECT id FROM business_rfqs WHERE rfq_number = $1`, href: () => null },
]

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  const raw = (request.nextUrl.searchParams.get('n') ?? '').slice(0, 60)
  const number = raw.trim().replace(/^#/, '').toUpperCase()
  const settings = await readNumberSettings(numberDb).catch(() => null)
  const explanations = explainNumber(number, settings)
  if (!number) return NextResponse.json({ explanations, found: [], names: {} })

  const may = (scope: string) => hasScope(admin.role, admin.scopes, scope)
  const found = (
    await Promise.all(
      LOOKUPS.filter(l => may(l.scope)).map(async l => {
        const row = await queryOne<{ id: string; ref?: string | null }>(`${l.sql} LIMIT 1`, [number]).catch(() => null)
        return row ? { kind: l.kind, href: l.href(row) } : null
      })
    )
  ).filter(Boolean)

  // A supplier is printed as its place in the order suppliers were added; a warehouse by the start of its code.
  const names: { supplier?: string; warehouse?: string } = {}
  const facts = explanations.flatMap(e => e.parts).filter(p => p.type === 'fact')
  const supplier = facts.find(p => p.type === 'fact' && p.fact === 'supplier' && typeof p.value === 'number')
  if (supplier && may('inventory:read')) {
    const row = await queryOne<{ name: string }>(
      `SELECT name FROM (SELECT name, row_number() OVER (ORDER BY created_at, id) AS n FROM suppliers) s WHERE n = $1`,
      [supplier.value]
    ).catch(() => null)
    if (row) names.supplier = row.name
  }
  const warehouse = facts.find(p => p.type === 'fact' && p.fact === 'warehouse' && typeof p.value === 'string')
  if (warehouse && (may('warehouses:read') || may('inventory:read'))) {
    const row = await queryOne<{ name: string; n: number }>(
      `SELECT min(name) AS name, count(*)::int AS n FROM warehouses WHERE upper(left(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'), 3)) = $1`,
      [warehouse.value]
    ).catch(() => null)
    if (row?.n === 1) names.warehouse = row.name
  }
  return NextResponse.json({ explanations, found, names })
}
