import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { removeOwnPasskey, renameOwnPasskey, requireStepUp } from '@/lib/auth/account-security'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f-]{36}$/i

export async function PATCH(request: NextRequest, ctx: Ctx) {
  const admin = await authenticateAdmin(request)
  if (!admin?.sessionId) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  const { id } = await ctx.params
  if (!UUID.test(id)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.account.passkeyNotFound') }, { status: 404 })
  }
  const body = await request.json().catch(() => ({}))
  return renameOwnPasskey(request, admin, id, body?.name)
}

export async function DELETE(request: NextRequest, ctx: Ctx) {
  const admin = await authenticateAdmin(request)
  if (!admin?.sessionId) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  const { id } = await ctx.params
  if (!UUID.test(id)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.account.passkeyNotFound') }, { status: 404 })
  }
  const stepUp = await requireStepUp(request, admin, 'security')
  if (stepUp) return stepUp
  return removeOwnPasskey(request, admin, id)
}
