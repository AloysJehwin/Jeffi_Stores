import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { getAllBrands, getAllCategories } from '@/lib/queries/catalog'
import { getSpecFilterFields } from '@/lib/catalog/product-attribute-filters'
import { PRODUCT_CHANNELS, productChannel } from '@/lib/channels/product-channels'
import { channelOfList, channelProductFields } from '@/lib/filters/fields/channel-products'
import { productFields } from '@/lib/filters/fields/products'
import { regionFields } from '@/lib/filters/region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'

// The line-item pickers (quotations, invoices, cash sale, orders) open the product list's filters.
const PRODUCT_SCOPES = ['products:read', 'quotations:read', 'invoices:read', 'orders:read', 'labels:read', 'inventory:read']

// The product list's filter fields, built from the store's categories, brands and spec keys. Pickers list
// active products only, so Status is left out. Prices carry the store's sign; abroad the GST rate and cash on delivery are left out.
// A sales channel's products (`amazon.products`) have all of them, led by the channel's own two, and on / not on the others.
export async function GET(request: NextRequest, { params }: { params: Promise<{ entity: string }> }) {
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { entity } = await params
  const channel = channelOfList(entity)
  if (entity !== 'products' && !channel) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const has = (s: string) => hasScope(admin.role, admin.scopes, s)
  if (channel ? !(has(productChannel(channel).readScope) && has('products:read')) : !PRODUCT_SCOPES.some(has))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  try {
    const [categories, brands, specFields, region] = await Promise.all([getAllCategories(), getAllBrands(), getSpecFilterFields(), getStoreRegion()])
    const cats: { id: string; name: string; parent_category_id: string | null }[] = categories || []
    const categoryOptions = cats
      .filter(c => !c.parent_category_id)
      .flatMap(cat => [
        { value: cat.id, label: cat.name },
        ...cats.filter(c => c.parent_category_id === cat.id).map(sub => ({ value: sub.id, label: `— ${sub.name}` })),
      ])
    const brandOptions = ((brands || []) as { id: string; name: string }[]).map(b => ({ value: b.id, label: b.name }))
    const others = channel ? PRODUCT_CHANNELS.filter(c => c !== channel && has(productChannel(c).readScope)) : []
    const all = productFields(categoryOptions, brandOptions, specFields, region.isIndia, others)
    const fields = channel ? [...channelProductFields(channel), ...all] : all.filter(f => f.name !== 'is_active')
    // A store abroad with Ship24 connected keeps the way-back statuses its parcels can report.
    const shown = region.isIndia ? region : await import('@/lib/shipping/aggregators/ship24-account').then(m => m.withReturnLegs(region)).catch(() => region)
    return NextResponse.json({ fields: regionFields(fields, shown) })
  } catch (err) {
    console.error('[filters/products/fields]', err)
    return NextResponse.json({ error: 'Failed to load filters' }, { status: 500 })
  }
}
