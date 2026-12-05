import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { cancelQrIntent, getQrIntent, qrIntentView, QR_INTENT_SCOPE } from '@/lib/payments/qr-intents'

export const dynamic = 'force-dynamic'

/** Closes the QR and cancels the intent. 409 (with the status) when it was paid first: keep polling it. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const admin = await authenticateAdmin(request)
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
    }
    const intent = await getQrIntent(id)
    if (!intent) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.payments.notFound') }, { status: 404 })
    }
    if (!hasScope(admin.role, admin.scopes, QR_INTENT_SCOPE[intent.kind])) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
    }

    const view = await qrIntentView((await cancelQrIntent(id)) ?? intent)
    if (view.status === 'cancelled' || view.status === 'expired') return NextResponse.json(view)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ ...view, error: view.error ?? t('api.payments.alreadyStatus', { status: view.status }) }, { status: 409 })
  } catch (err: any) {
    console.error('[admin/payments/qr-intents/[id]/cancel] failed', err)
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err?.message || t('api.common.serverError') }, { status: 500 })
  }
}
