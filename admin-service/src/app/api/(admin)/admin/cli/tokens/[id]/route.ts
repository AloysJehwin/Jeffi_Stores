import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { signedInAdmin } from '@/lib/auth/admin-principal'
import { revokeApiToken } from '@/lib/auth/api-tokens'
import { hasScope } from '@/lib/auth/scopes'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Revoke one token: your own, or (the store's owner) anyone's, service-account keys included.
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await signedInAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
  }
  const ok = await revokeApiToken({ id, tenantId: admin.tenantId, adminId: hasScope(admin.role, admin.scopes, 'team:write') ? undefined : admin.adminId })
  if (!ok) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
  }
  return NextResponse.json({ success: true })
}
