import crypto from 'crypto'
import redis from '@/lib/shared/redis'

// Short-lived state for controller sign-in, in Redis under ctl:* (apart from the admin panel's keys): sign-in and
// onboarding tickets, email codes, and the wrong-factor lockout.

export type TicketPurpose = 'verify' | 'onboard'
export interface ControllerTicket {
  userId: string
  purpose: TicketPurpose
  /** What this sign-in has proved so far. */
  amr: string[]
  certCN?: string | null
  /** The normalised serial the certificate gate accepted. */
  certSerial?: string | null
  /** verify tickets: what the second factor leads to (a session, or back into onboarding). */
  next?: 'session' | 'onboard'
}

const TICKET_TTL_S: Record<TicketPurpose, number> = { verify: 300, onboard: 30 * 60 }
const tkey = (t: string) => `ctl:ticket:${t}`

export async function issueTicket(t: ControllerTicket): Promise<string> {
  const token = crypto.randomBytes(24).toString('hex')
  await redis.set(tkey(token), JSON.stringify(t), 'EX', TICKET_TTL_S[t.purpose])
  return token
}

/** Reads a ticket without using it up. An onboarding ticket's life is renewed on each step. */
export async function readTicket(token: unknown, purpose: TicketPurpose): Promise<ControllerTicket | null> {
  if (typeof token !== 'string' || !/^[0-9a-f]{48}$/.test(token)) return null
  const raw = await redis.get(tkey(token))
  if (!raw) return null
  try {
    const t = JSON.parse(raw) as ControllerTicket
    if (t.purpose !== purpose || !t.userId) return null
    if (purpose === 'onboard') await redis.set(tkey(token), raw, 'EX', TICKET_TTL_S.onboard)
    return t
  } catch {
    return null
  }
}

/** Single use: of two concurrent replays only one gets the ticket. */
export async function takeTicket(token: unknown, purpose: TicketPurpose): Promise<ControllerTicket | null> {
  if (typeof token !== 'string' || !/^[0-9a-f]{48}$/.test(token)) return null
  const key = tkey(token)
  const raw: string | null = typeof redis.getdel === 'function' ? await redis.getdel(key) : await redis.get(key).then(async (v: string | null) => (await redis.del(key), v))
  if (!raw) return null
  try {
    const t = JSON.parse(raw) as ControllerTicket
    return t.purpose === purpose && t.userId ? t : null
  } catch {
    return null
  }
}

// ── Email codes: their own namespace, so an admin-panel code never works here. ──

const CODE_TTL_S = 600
const CODE_ATTEMPTS = 5
const COOLDOWNS_S = [30, 60, 120, 300, 600]
const hash = (c: string) => crypto.createHash('sha256').update(c).digest('hex')
const ckey = (email: string) => `ctl:code:${email.toLowerCase()}`
const skey = (email: string) => `ctl:code-send:${email.toLowerCase()}`

/** Seconds to wait before another code may be sent; 0 = now. */
export async function codeCooldown(email: string): Promise<number> {
  const raw = await redis.get(skey(email))
  if (!raw) return 0
  const { n, last } = JSON.parse(raw) as { n: number; last: number }
  const wait = COOLDOWNS_S[Math.min(n - 1, COOLDOWNS_S.length - 1)] - (Math.floor(Date.now() / 1000) - last)
  return Math.max(0, wait)
}

/** A fresh 6-digit code for this address (the caller sends it). Returns the code and the next cooldown. */
export async function newEmailCode(email: string): Promise<{ code: string; retryAfter: number }> {
  const code = String(crypto.randomInt(100000, 1000000))
  const raw = await redis.get(skey(email))
  const n = raw ? (JSON.parse(raw) as { n: number }).n : 0
  await redis.set(ckey(email), JSON.stringify({ hash: hash(code), attempts: 0 }), 'EX', CODE_TTL_S)
  await redis.set(skey(email), JSON.stringify({ n: n + 1, last: Math.floor(Date.now() / 1000) }), 'EX', 3600)
  return { code, retryAfter: COOLDOWNS_S[Math.min(n, COOLDOWNS_S.length - 1)] }
}

/** Checks and burns the code; five wrong tries burn it too. */
export async function checkEmailCode(email: string, code: unknown): Promise<boolean> {
  const c = String(code ?? '').trim()
  if (!/^\d{6}$/.test(c)) return false
  const key = ckey(email)
  const raw = await redis.get(key)
  if (!raw) return false
  const pending = JSON.parse(raw) as { hash: string; attempts: number }
  if (crypto.timingSafeEqual(Buffer.from(hash(c)), Buffer.from(pending.hash))) {
    await redis.del(key)
    await redis.del(skey(email))
    return true
  }
  if (pending.attempts + 1 >= CODE_ATTEMPTS) await redis.del(key)
  else await redis.set(key, JSON.stringify({ ...pending, attempts: pending.attempts + 1 }), 'EX', Math.max(1, Number(await redis.ttl(key)) || CODE_TTL_S))
  return false
}

// ── Lockout: eight wrong second factors in 15 minutes lock that member's second step and step-ups. ──

const FAIL_MAX = 8
const FAIL_WINDOW_S = 15 * 60
const fkey = (userId: string) => `ctl:fail:${userId}`

export async function lockedFor(userId: string): Promise<number> {
  try {
    const n = Number(await redis.get(fkey(userId))) || 0
    if (n < FAIL_MAX) return 0
    return Math.max(1, Number(await redis.ttl(fkey(userId))) || FAIL_WINDOW_S)
  } catch {
    return 0
  }
}

export async function recordFailure(userId: string): Promise<void> {
  try {
    const n = await redis.incr(fkey(userId))
    if (n === 1 || (await redis.ttl(fkey(userId))) < 0) await redis.set(fkey(userId), String(n), 'EX', FAIL_WINDOW_S)
  } catch {
    /* the route rate limit still applies */
  }
}

export async function clearFailures(userId: string): Promise<void> {
  await Promise.resolve(redis.del(fkey(userId))).catch(() => {})
}
