import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { attributeValuesResponse } from '@/lib/catalog/product-attribute-filters'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!hasScope(admin.role, admin.scopes, 'controls:read')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  return attributeValuesResponse(request)
}
