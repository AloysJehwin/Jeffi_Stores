import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import {
  CatalogError,
  catalogAccess,
  catalogSummary,
  deleteCatalogItem,
  lacksCatalogScope,
  listCatalogItems,
  listCatalogs,
  listSyncableProducts,
  saveCatalog,
  savedCatalog,
  syncProducts,
} from '@/lib/social/catalog'

export const dynamic = 'force-dynamic'

const fail = (e: unknown) =>
  e instanceof CatalogError
    ? NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
    : NextResponse.json({ error: e instanceof Error ? e.message : 'Catalog request failed' }, { status: 500 })

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:read')
  if (admin instanceof NextResponse) return admin
  if (request.nextUrl.searchParams.get('products')) return NextResponse.json({ products: await listSyncableProducts() })
  const tenantId = await resolveTenantId()
  const access = await catalogAccess(tenantId)
  if (!access) return NextResponse.json({ state: 'not_connected', catalogs: [], selected: null, summary: null, items: [] })
  if (lacksCatalogScope(access)) return NextResponse.json({ state: 'reconnect', catalogs: [], selected: null, summary: null, items: [] })
  try {
    const selected = await savedCatalog()
    const [catalogs, summary, items] = await Promise.all([
      listCatalogs(access),
      selected ? catalogSummary(selected.id, access.token) : null,
      selected ? listCatalogItems(selected.id, access.token) : [],
    ])
    return NextResponse.json({ state: 'ready', catalogs, selected, summary, items })
  } catch (e) {
    if (e instanceof CatalogError && e.code === 'permission') {
      return NextResponse.json({ state: 'reconnect', error: e.message, catalogs: [], selected: null, summary: null, items: [] })
    }
    return fail(e)
  }
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const body = await request.json().catch(() => ({}))
  const tenantId = await resolveTenantId()
  const access = await catalogAccess(tenantId)
  if (!access) return NextResponse.json({ error: 'Connect Facebook in Accounts first' }, { status: 400 })
  if (lacksCatalogScope(access)) return NextResponse.json({ error: 'Reconnect Facebook in Accounts to allow catalog access' }, { status: 403 })
  try {
    if (body.action === 'select') {
      const catalogId = String(body.catalogId ?? '')
      if (!catalogId) return NextResponse.json({ error: 'catalogId required' }, { status: 400 })
      const known = await listCatalogs(access)
      const hit = known.find(c => c.id === catalogId)
      if (!hit) return NextResponse.json({ error: 'That catalog is not available to this connection' }, { status: 400 })
      await saveCatalog({ id: hit.id, name: hit.name })
      return NextResponse.json({ ok: true, selected: { id: hit.id, name: hit.name } })
    }
    const selected = await savedCatalog()
    if (!selected) return NextResponse.json({ error: 'Choose a catalog first' }, { status: 400 })
    if (body.action === 'sync') {
      const ids = Array.isArray(body.productIds) ? body.productIds.map(String) : undefined
      return NextResponse.json({ ok: true, ...(await syncProducts(selected.id, access.token, ids)) })
    }
    if (body.action === 'delete') {
      const retailerId = String(body.retailerId ?? '')
      if (!retailerId) return NextResponse.json({ error: 'retailerId required' }, { status: 400 })
      return NextResponse.json({ ok: true, ...(await deleteCatalogItem(selected.id, access.token, retailerId)) })
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (e) {
    return fail(e)
  }
}
