import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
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
import { notForEcom, socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

const fail = async (e: unknown) => {
  if (e instanceof CatalogError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
  if (e instanceof Error) return NextResponse.json({ error: e.message }, { status: 500 })
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.social.catalogFailed') }, { status: 500 })
}

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:read')
  if (admin instanceof NextResponse) return admin
  if (admin.controller) return notForEcom()
  if (request.nextUrl.searchParams.get('products')) return NextResponse.json({ products: await listSyncableProducts() })
  const tenantId = await socialOwner(admin)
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
  if (admin.controller) return notForEcom()
  const body = await request.json().catch(() => ({}))
  const tenantId = await socialOwner(admin)
  const access = await catalogAccess(tenantId)
  if (!access) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.social.connectFacebookFirst') }, { status: 400 })
  }
  if (lacksCatalogScope(access)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.social.reconnectCatalog') }, { status: 403 })
  }
  try {
    if (body.action === 'select') {
      const catalogId = String(body.catalogId ?? '')
      if (!catalogId) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.social.catalogIdRequired') }, { status: 400 })
      }
      const known = await listCatalogs(access)
      const hit = known.find(c => c.id === catalogId)
      if (!hit) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.social.catalogUnavailable') }, { status: 400 })
      }
      await saveCatalog({ id: hit.id, name: hit.name })
      return NextResponse.json({ ok: true, selected: { id: hit.id, name: hit.name } })
    }
    const selected = await savedCatalog()
    if (!selected) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.social.chooseCatalog') }, { status: 400 })
    }
    if (body.action === 'sync') {
      const ids = Array.isArray(body.productIds) ? body.productIds.map(String).slice(0, 500) : undefined
      return NextResponse.json({ ok: true, ...(await syncProducts(selected.id, access.token, ids)) })
    }
    if (body.action === 'delete') {
      const retailerId = String(body.retailerId ?? '')
      if (!retailerId) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.social.retailerIdRequired') }, { status: 400 })
      }
      return NextResponse.json({ ok: true, ...(await deleteCatalogItem(selected.id, access.token, retailerId)) })
    }
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unknownAction') }, { status: 400 })
  } catch (e) {
    return fail(e)
  }
}
