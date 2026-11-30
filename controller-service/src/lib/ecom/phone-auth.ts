import 'server-only'
import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import redis from '@/lib/shared/redis'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { checkSendPhoneOtpRateLimit, generateOTP, recordSendPhoneOtp, storePhoneOTP } from '@/lib/auth/otp'
import { deliverPhoneOtp } from '@/lib/auth/phone-otp-delivery'
import { normalizeOwnerPhone, type Owner } from '@/lib/tenant-registry'

const TICKET_TTL_S = 900
const IP_WINDOW_S = 3600
const IP_MAX_SENDS = 20

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** A phone proven by OTP, waiting for the email step. The ticket is the only thing the client holds. */
export async function createPhoneTicket(phoneE164: string): Promise<string> {
  const ticket = randomBytes(24).toString('base64url')
  await redis.set(`ecom:phone-ticket:${ticket}`, phoneE164, 'EX', TICKET_TTL_S)
  return ticket
}

export async function readPhoneTicket(ticket: unknown): Promise<string | null> {
  if (typeof ticket !== 'string' || !/^[\w-]{20,64}$/.test(ticket)) return null
  return redis.get(`ecom:phone-ticket:${ticket}`)
}

export async function deletePhoneTicket(ticket: string): Promise<void> {
  await redis.del(`ecom:phone-ticket:${ticket}`)
}

/** The signed-in owner for /api/ecom/account/* (no tenant needed), or a 401. */
export async function accountOwner(request: NextRequest): Promise<Owner | NextResponse> {
  const jar = await cookies()
  const owner = await resolveOwnerSession(jar.get(OWNER_COOKIE)?.value, extractSessionSignals(request))
  return owner ?? NextResponse.json({ error: 'Not signed in' }, { status: 401 })
}

/** Normalizes the phone, applies the per-IP and per-phone send limits, stores a code and delivers it. Never logs the code. */
export async function sendPhoneCode(
  request: NextRequest,
  rawPhone: unknown,
  extra: { email?: string | null; name?: string | null } = {}
): Promise<{ phone: { e164: string; local: string }; res: NextResponse } | { res: NextResponse }> {
  const phone = normalizeOwnerPhone(String(rawPhone || ''))
  if (!phone) return { res: NextResponse.json({ error: 'Enter a valid 10-digit mobile number' }, { status: 400 }) }

  const ip = (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'
  const ipKey = `ecom:phone-otp:ip:${ip}`
  const n = await redis.incr(ipKey)
  if (n === 1) await redis.expire(ipKey, IP_WINDOW_S)
  if (n > IP_MAX_SENDS) {
    return { res: NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 }) }
  }

  const rl = await checkSendPhoneOtpRateLimit(phone.local)
  if (!rl.allowed) {
    return {
      res: NextResponse.json(
        { error: `Please wait ${rl.retryAfter}s before requesting another OTP.`, retryAfter: rl.retryAfter },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } }
      ),
    }
  }
  const otp = generateOTP()
  await storePhoneOTP(phone.local, otp)
  const channel = await deliverPhoneOtp({ phone: phone.local, otp, email: extra.email ?? null, name: extra.name ?? null })
  if (!channel) return { res: NextResponse.json({ error: 'Failed to send OTP. Please try again.' }, { status: 500 }) }
  await recordSendPhoneOtp(phone.local)
  return { phone, res: NextResponse.json({ message: 'OTP sent', channel, nextCooldown: rl.nextCooldown }) }
}
