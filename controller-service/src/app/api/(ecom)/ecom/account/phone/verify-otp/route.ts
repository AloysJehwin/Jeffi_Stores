import { NextRequest, NextResponse } from 'next/server'
import { verifyPhoneOTP } from '@/lib/auth/otp'
import { normalizeOwnerPhone, setOwnerPhone } from '@/lib/tenant-registry'
import { accountOwner } from '@controller/lib/ecom/phone-auth'
import { attachOutreachSitesByPhone } from '@controller/lib/outreach/claim'
import { moveWhatsAppNews } from '@controller/lib/ecom/whatsapp-opt-in'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Signed-in owner confirms the code and saves the phone as verified. body: { phone, code }.
export async function POST(request: NextRequest) {
  try {
    const owner = await accountOwner(request)
    if (owner instanceof NextResponse) return owner
    const { phone, code } = await request.json().catch(() => ({}))
    const p = normalizeOwnerPhone(String(phone || ''))
    if (!p || !code) return NextResponse.json({ error: await controllerApi('mobileNumberAndCodeAreRequired') }, { status: 400 })

    const result = await verifyPhoneOTP(p.local, String(code))
    if (!result.valid) return NextResponse.json({ error: result.message }, { status: 400 })

    const set = await setOwnerPhone(owner.id, p.e164, { verified: true })
    if (!set.ok) {
      return NextResponse.json({ error: await controllerApi('thisMobileNumberIsAlreadyInUse') }, { status: 409 })
    }
    await moveWhatsAppNews(owner.id, owner.phone, p.e164)
    await attachOutreachSitesByPhone(owner.id, p.e164)
    return NextResponse.json({ message: await controllerApi('mobileNumberVerified'), phone: p.e164, phoneVerified: true })
  } catch {
    return NextResponse.json({ error: await controllerApi('failedToVerifyOtp') }, { status: 500 })
  }
}
