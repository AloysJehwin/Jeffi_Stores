import { NextRequest, NextResponse } from 'next/server'
import { accountOwner } from '@controller/lib/ecom/phone-auth'
import { allowWhatsAppNews, endWhatsAppNews } from '@controller/lib/ecom/whatsapp-opt-in'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Signed-in owner turns WhatsApp news on (for their verified number) or off. body: { on }.
export async function POST(request: NextRequest) {
  const owner = await accountOwner(request)
  if (owner instanceof NextResponse) return owner
  const body = await request.json().catch(() => null)
  if (typeof body?.on !== 'boolean') return NextResponse.json({ error: await controllerApi('invalidJson') }, { status: 400 })
  if (!body.on) {
    await endWhatsAppNews(owner.id)
    return NextResponse.json({ phone: null })
  }
  const phone = owner.phone_verified_at ? await allowWhatsAppNews(owner.id, owner.phone) : null
  if (!phone) return NextResponse.json({ error: await controllerApi('enterAValid10DigitMobileNumber') }, { status: 400 })
  return NextResponse.json({ phone })
}
