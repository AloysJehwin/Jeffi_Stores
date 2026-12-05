import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { sendSecondFactor } from '@/lib/auth/admin-login'

export const dynamic = 'force-dynamic'

// Sends the sign-in code for a text/WhatsApp or email second factor: {ticket, method}.
export async function POST(request: NextRequest) {
  try {
    return await sendSecondFactor(request, await request.json().catch(() => ({})), 'admin')
  } catch {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.serverError') }, { status: 500 })
  }
}
