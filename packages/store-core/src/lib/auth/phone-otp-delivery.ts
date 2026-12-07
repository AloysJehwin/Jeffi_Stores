import 'server-only'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { sendOTPWhatsApp } from '@/lib/shared/whatsapp'
import { sendOTPSMS } from '@/lib/shared/sms'
import { sendPhoneOTPEmail } from '@/lib/email'
import type { SenderAudience } from '@/lib/messaging/audiences'

export type PhoneOtpChannel = 'whatsapp' | 'sms' | 'email'

/**
 * A mobile-number verification code goes by WhatsApp; SMS when WhatsApp is off in Site Controls
 * (or can't send); email when neither can. Returns the channel used, or null when nothing went out.
 * audience: which of the tenant's numbers sends it (ecom = the flagship's owner-portal number).
 */
export async function deliverPhoneOtp(p: {
  phone: string
  otp: string
  email?: string | null
  name?: string | null
  audience?: SenderAudience
}): Promise<PhoneOtpChannel | null> {
  const flags = await getFeatureFlags()
  if (flags.whatsappEnabled && (await sendOTPWhatsApp({ phone: p.phone, otp: p.otp, audience: p.audience }))) return 'whatsapp'
  if (flags.smsEnabled && (await sendOTPSMS({ phone: p.phone, otp: p.otp, audience: p.audience }))) return 'sms'
  if (p.email && (await sendPhoneOTPEmail(p.email, p.otp, p.phone, p.name || undefined)).success) return 'email'
  console.warn(`[phone-otp] not delivered: whatsapp ${flags.whatsappEnabled ? 'failed' : 'off'}, sms ${flags.smsEnabled ? 'failed' : 'off'}, ${p.email ? 'email failed' : 'no email'}`)
  return null
}
