import { NextRequest, NextResponse } from 'next/server'
import { findOwnerByVerifiedPhone, normalizeOwnerPhone } from '@/lib/tenant-registry'
import { accountOwner, sendPhoneCode } from '@controller/lib/ecom/phone-auth'
import { controllerApi } from '@/lib/i18n/api-text'
import { foreignNumber } from '@controller/lib/region/signup-countries'

export const dynamic = 'force-dynamic'

// Signed-in owner adds or changes their phone: a code to the new number. body: { phone }.
export async function POST(request: NextRequest) {
  try {
    const owner = await accountOwner(request)
    if (owner instanceof NextResponse) return owner
    const { phone } = await request.json().catch(() => ({}))
    if (foreignNumber(phone)) return NextResponse.json({ error: await controllerApi('codesReachIndianNumbersOnly') }, { status: 400 })
    const p = normalizeOwnerPhone(String(phone || ''))
    if (!p) return NextResponse.json({ error: await controllerApi('enterAValid10DigitMobileNumber') }, { status: 400 })
    const holder = await findOwnerByVerifiedPhone(p.e164)
    if (holder && holder.id !== owner.id) {
      return NextResponse.json({ error: await controllerApi('thisMobileNumberIsAlreadyInUse') }, { status: 409 })
    }
    return (await sendPhoneCode(request, phone, { email: owner.email, name: owner.name })).res
  } catch {
    return NextResponse.json({ error: await controllerApi('failedToSendOtp') }, { status: 500 })
  }
}
