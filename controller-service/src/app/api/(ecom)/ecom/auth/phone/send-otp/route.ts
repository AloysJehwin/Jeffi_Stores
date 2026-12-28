import { NextRequest, NextResponse } from 'next/server'
import { controlPlanePool, normalizeOwnerPhone } from '@/lib/tenant-registry'
import { sendPhoneCode } from '@controller/lib/ecom/phone-auth'
import { controllerApi } from '@/lib/i18n/api-text'
import { foreignNumber } from '@controller/lib/region/signup-countries'
import { takeLinkSend } from '@controller/lib/ecom/sign-in-link'

export const dynamic = 'force-dynamic'

// Ecom OWNER phone sign-in, step 1: a code to the mobile number (WhatsApp, then SMS, then the owner's email when the
// number is on a verified owner). body: { phone } or { link }: a sign-in link's code, whose number never reaches the
// browser (lib/ecom/sign-in-link). The message is Jeffi Stores', not a store's.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    let phone = body?.phone
    if (body?.link !== undefined) {
      phone = await takeLinkSend(body.link)
      if (!phone) return NextResponse.json({ error: await controllerApi('signInLinkEnded'), linkEnded: true }, { status: 410 })
    }
    if (foreignNumber(phone)) return NextResponse.json({ error: await controllerApi('codesReachIndianNumbersOnly') }, { status: 400 })
    const p = normalizeOwnerPhone(String(phone || ''))
    let email: string | null = null
    if (p) {
      const r = await controlPlanePool()
        .query<{ email: string }>(`SELECT email FROM owners WHERE phone=$1 AND phone_verified_at IS NOT NULL`, [p.e164])
        .catch(() => null)
      email = r?.rows[0]?.email ?? null
    }
    const sent = await sendPhoneCode(request, phone, { email })
    return sent.res
  } catch {
    return NextResponse.json({ error: await controllerApi('failedToSendOtp') }, { status: 500 })
  }
}
