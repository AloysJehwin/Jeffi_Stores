import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope, type AdminJWTPayload } from '@/lib/auth/jwt'
import { channelProductsEntity } from '@/lib/filters/entities/channel-products'
import { readScopes } from '@/lib/filters/scopes'
import { isProductChannel, productChannel, type ProductChannel } from './product-channels'
import { withPlan } from './route'

export async function notFound(): Promise<NextResponse> {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
}

/** Who asks for a channel's products: it takes the channel's read scope, the products' and the channel's plan. */
export async function productsAdmin(request: NextRequest, channel: string): Promise<{ channel: ProductChannel; admin: AdminJWTPayload } | NextResponse> {
  if (!isProductChannel(channel)) return notFound()
  const { name, readScope } = productChannel(channel)
  const admin = await withPlan(await requireAdminScope(request, readScopes(channelProductsEntity(channel))), readScope, name)
  return admin instanceof NextResponse ? admin : { channel, admin }
}
