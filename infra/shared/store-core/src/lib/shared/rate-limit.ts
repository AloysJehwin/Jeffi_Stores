import { NextRequest, NextResponse } from 'next/server'
import { clientIp } from '@/lib/edge/client-ip'

export interface RateLimitConfig {
  windowSecs: number
  max: number
}

const TIERS: Array<{ pattern: RegExp; config: RateLimitConfig }> = [
  { pattern: /^\/api\/admin\/login/, config: { windowSecs: 60, max: 5 } },
  { pattern: /^\/api\/admin\/mfa\//, config: { windowSecs: 60, max: 10 } },
  // Passkey sign-in is two calls per attempt (options, then the assertion).
  { pattern: /^\/api\/admin\/auth\/passkey/, config: { windowSecs: 60, max: 20 } },
  { pattern: /^\/api\/controller\/auth\//, config: { windowSecs: 60, max: 20 } },
  // Terminal sign-in and credential fetches (infra/docs/TEAM_DEV_CREDENTIALS.md). A waiting terminal polls every 5 s.
  { pattern: /^\/api\/dev-cli\/start$/, config: { windowSecs: 600, max: 10 } },
  { pattern: /^\/api\/dev-cli\/poll$/, config: { windowSecs: 600, max: 300 } },
  { pattern: /^\/api\/dev-cli\//, config: { windowSecs: 600, max: 60 } },
  { pattern: /^\/api\/auth\/send-otp/, config: { windowSecs: 60, max: 5 } },
  { pattern: /^\/api\/auth\/verify-otp/, config: { windowSecs: 60, max: 10 } },
  { pattern: /^\/api\/auth\/login/, config: { windowSecs: 60, max: 10 } },
  { pattern: /^\/api\/auth\/signup/, config: { windowSecs: 60, max: 5 } },
  // Session re-binding runs for every signed-in browser, many of which share one carrier IP.
  // It does nothing without a valid key signature, so the login-grade limit below is not needed.
  { pattern: /^\/api\/auth\/rt$/, config: { windowSecs: 10, max: 60 } },
  // Every page load asks who is signed in, from the same shared addresses, and there is nothing to guess.
  { pattern: /^\/api\/auth\/me$/, config: { windowSecs: 10, max: 60 } },
  { pattern: /^\/api\/auth\//, config: { windowSecs: 60, max: 20 } },
  { pattern: /^\/api\/search/, config: { windowSecs: 10, max: 20 } },
  { pattern: /^\/api\/products/, config: { windowSecs: 10, max: 30 } },
  { pattern: /^\/api\/coupons/, config: { windowSecs: 60, max: 10 } },
  { pattern: /^\/api\/orders\/create/, config: { windowSecs: 60, max: 10 } },
  { pattern: /^\/api\/upload/, config: { windowSecs: 60, max: 20 } },
  { pattern: /^\/api\/forms\//, config: { windowSecs: 60, max: 10 } },
  // A store in Europe's withdrawal declaration: each one is recorded and confirmed by email.
  { pattern: /^\/api\/withdrawal$/, config: { windowSecs: 3600, max: 10 } },
  // A Showcase claim link redeems a bearer token: login-grade.
  { pattern: /^\/api\/ecom\/claim(\/|$)/, config: { windowSecs: 60, max: 10 } },
  // Photo search shares the platform's library quota; a made picture is paid work.
  { pattern: /^\/api\/ecom\/onboard\/showcase\/pictures(\/|$)/, config: { windowSecs: 60, max: 40 } },
  { pattern: /^\/api\/ecom\/partners\/apply$/, config: { windowSecs: 3600, max: 5 } },
  // Coupon codes of the platform can be guessed at; a page reads them once.
  { pattern: /^\/api\/ecom\/coupons(\/|$)/, config: { windowSecs: 60, max: 20 } },
  // Staff capture surface (email-OTP, no client cert): login-grade limits on auth, normal on the rest.
  { pattern: /^\/api\/staff\/auth\//, config: { windowSecs: 60, max: 5 } },
  { pattern: /^\/api\/certportal\/auth\//, config: { windowSecs: 60, max: 5 } },
  { pattern: /^\/api\/staff\//, config: { windowSecs: 10, max: 30 } },
  { pattern: /^\/api\/admin\/session\//, config: { windowSecs: 60, max: 30 } },
  { pattern: /^\/api\/support\//, config: { windowSecs: 10, max: 15 } },
  // A browser's fault report (lib/shared/client-errors.ts): a page sends at most five.
  { pattern: /^\/api\/client-errors$/, config: { windowSecs: 60, max: 20 } },
  // Anonymous AI a shopper's page asks for, billed to the store's wallet.
  { pattern: /^\/api\/(ai-pitch|ai-cart-insight|ai-recap|ai-affirmation)(\/|$)/, config: { windowSecs: 60, max: 60 } },
  { pattern: /^\/api\/reviews\/generate(\/|$)/, config: { windowSecs: 60, max: 10 } },
  { pattern: /^\/api\/customer-agent\//, config: { windowSecs: 60, max: 20 } },
  // Public workflow chat and form triggers run the platform's AI.
  { pattern: /^\/api\/webhooks\/outreach-workflows\/(chat|form)\//, config: { windowSecs: 60, max: 30 } },
  // Marketplace order pushes arrive in bursts from a few IPs; a token guards them.
  { pattern: /^\/(api\/webhooks\/(myntra|ajio|flipkart|marketplaces)|storefront\/v4|failureinventory)(\/|$)/, config: { windowSecs: 10, max: 2000 } },
  // IndiaMART and JustDial send one enquiry a call, for all stores from the same few addresses.
  { pattern: /^\/api\/webhooks\/enquiries\//, config: { windowSecs: 10, max: 100 } },
  { pattern: /^\/api\/webhooks\//, config: { windowSecs: 10, max: 200 } },
  { pattern: /^\/api\//, config: { windowSecs: 10, max: 60 } },
]

const memStore = new Map<string, { count: number; expiry: number }>()

function getClientIp(request: NextRequest): string {
  return clientIp(request.headers)
}

export function getTier(pathname: string): RateLimitConfig | null {
  for (const { pattern, config } of TIERS) {
    if (pattern.test(pathname)) return config
  }
  return null
}

async function redisIncrExpire(key: string, windowSecs: number): Promise<{ count: number; ttl: number } | null> {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!redisUrl || !redisToken) return null

  try {
    // Single pipelined round-trip: INCR + EXPIRE. We don't need a separate TTL
    // fetch — the worst-case Retry-After is the full window, which is fine.
    const res = await fetch(`${redisUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redisToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', key],
        ['EXPIRE', key, String(windowSecs)],
      ]),
    })
    if (!res.ok) return null
    const data = (await res.json()) as Array<{ result: number }>
    const count = data?.[0]?.result
    if (typeof count !== 'number') return null
    return { count, ttl: windowSecs }
  } catch (err) {
    console.error('[route]', err)
    return null
  }
}

function memIncrExpire(key: string, windowSecs: number): { count: number; ttl: number } {
  const now = Date.now()
  const entry = memStore.get(key)

  if (!entry || now > entry.expiry) {
    const expiry = now + windowSecs * 1000
    memStore.set(key, { count: 1, expiry })
    return { count: 1, ttl: windowSecs }
  }

  entry.count++
  const ttl = Math.ceil((entry.expiry - now) / 1000)
  return { count: entry.count, ttl }
}

export async function applyRateLimit(request: NextRequest): Promise<NextResponse | null> {
  const { pathname } = request.nextUrl
  const config = getTier(pathname)
  if (!config) return null

  const ip = getClientIp(request)
  const pathKey = pathname.split('/').slice(0, 4).join('/')
  const key = `rl:${ip}:${pathKey}`

  const result = (await redisIncrExpire(key, config.windowSecs)) ?? memIncrExpire(key, config.windowSecs)

  if (result.count > config.max) {
    return NextResponse.json(
      { error: 'Too many requests. Please slow down.' },
      {
        status: 429,
        headers: {
          'Retry-After': String(result.ttl),
          // A CDN in front must never keep a 429 for the next caller.
          'Cache-Control': 'no-store',
          'X-RateLimit-Limit': String(config.max),
          'X-RateLimit-Remaining': '0',
          'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + result.ttl),
        },
      }
    )
  }

  return null
}
