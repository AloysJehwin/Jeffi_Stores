import 'server-only'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { sendOTPWhatsApp } from '@/lib/shared/whatsapp'
import { sendOTPSMS } from '@/lib/shared/sms'
import { sendPhoneOTPEmail } from '@/lib/email'
import { isReachableBy, toE164 } from '@/lib/shared/phone'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'
import { reachesAbroad } from '@/lib/messaging/abroad'
import type { SenderAudience } from '@/lib/messaging/audiences'

export type PhoneOtpChannel = 'whatsapp' | 'sms' | 'email'

/**
 * A mobile-number verification code goes by WhatsApp; SMS when WhatsApp is off in Site Controls
 * (or can't send); email when neither can. Returns the channel used, or null when nothing went out.
 * WhatsApp and SMS only take numbers they can reach: Indian ones from a store in India, and from one abroad those its
 * own number serves. Any other goes by email.
 * country: the store's, for a number without its code; the current tenant's when not given.
 * audience: which of the tenant's numbers sends it (ecom = the flagship's owner-portal number).
 */
export async function deliverPhoneOtp(p: {
  phone: string
  otp: string
  email?: string | null
  name?: string | null
  audience?: SenderAudience
  country?: string
}): Promise<PhoneOtpChannel | null> {
  const flags = await getFeatureFlags()
  const e164 = toE164(p.phone, p.country || getCurrentTenant()?.country || INDIA_REGION.country)
  const reaches = async (channel: 'whatsapp' | 'sms', on: boolean) => !!e164 && (on ? isReachableBy(channel, e164) : await reachesAbroad(channel, e164))
  const [whatsapp, sms] = await Promise.all([reaches('whatsapp', flags.whatsappEnabled), reaches('sms', flags.smsEnabled)])
  if (whatsapp && (await sendOTPWhatsApp({ phone: e164, otp: p.otp, audience: p.audience }))) return 'whatsapp'
  if (sms && (await sendOTPSMS({ phone: e164, otp: p.otp, audience: p.audience }))) return 'sms'
  if (p.email && (await sendPhoneOTPEmail(p.email, p.otp, p.phone, p.name || undefined)).success) return 'email'
  const state = (on: boolean, can: boolean) => (!on ? 'off' : can ? 'failed' : 'cannot reach the number')
  console.warn(`[phone-otp] not delivered: whatsapp ${state(flags.whatsappEnabled, whatsapp)}, sms ${state(flags.smsEnabled, sms)}, ${p.email ? 'email failed' : 'no email'}`)
  return null
}
