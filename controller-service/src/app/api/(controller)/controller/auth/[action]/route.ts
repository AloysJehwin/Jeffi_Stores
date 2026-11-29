import { NextRequest, NextResponse } from 'next/server'
import { generateOTP, storeOTP, checkSendOtpRateLimit, recordSendOtp, verifyOTP, deleteOTP, resetSendOtpCounter } from '@/lib/auth/otp'
import { sendAdminOTPEmail } from '@/lib/email'
import { resolveAdminByEmail, enforceCertGate, type ResolvedAdmin } from '@/lib/auth/admin-identity'
import { controllerRefusal } from '@/lib/auth/controller-access'
import { continueAfterIdentity, passkeyIdentity, verifySecondFactorCode, verifySecondFactorPasskey } from '@/lib/auth/admin-login'
import { stepUpChallenge, stepUpVerify } from '@/lib/auth/account-security'
import { isControllerSession } from '@/lib/auth/admin-session-auth'
import { authenticateAdmin } from '@/lib/auth/jwt'

export const dynamic = 'force-dynamic'

// controller.<root> sign-in, apart from the admin panel's: email code or a passkey, then a passkey or authenticator
// code every time (recovery codes and text/email codes are not accepted here). Owners only (CONTROLLER_OWNER_EMAILS),
// behind the same platform certificate gate. The session cookie is controller_sid, host-only.

type Ctx = { params: Promise<{ action: string }> }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const NOT_OWNER = 'This account cannot use the controller.'

async function ownerGate(request: NextRequest, admin: ResolvedAdmin) {
  if (controllerRefusal({ email: admin.email, role: admin.role, tenantId: null, kind: 'session' })) {
    return { ok: false as const, status: 403, error: NOT_OWNER }
  }
  const gate = await enforceCertGate(admin, request.headers.get('x-client-cert-cn') || '', request.headers.get('x-client-cert-serial') || '')
  return gate.ok ? { ok: true as const, certCN: gate.certCN } : { ok: false as const, status: gate.status || 403, error: gate.error || 'Forbidden' }
}

async function emailStart(request: NextRequest, body: { email?: unknown }) {
  const email = typeof body.email === 'string' ? body.email.trim() : ''
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: 'A valid email is required' }, { status: 400 })
  const rate = await checkSendOtpRateLimit(email)
  if (!rate.allowed) return NextResponse.json({ error: 'Please wait before requesting another code.', retryAfter: rate.retryAfter }, { status: 429 })
  const admin = await resolveAdminByEmail(email)
  if (!admin) return NextResponse.json({ error: NOT_OWNER }, { status: 403 })
  const g = await ownerGate(request, admin)
  if (!g.ok) return NextResponse.json({ error: g.error }, { status: g.status })
  const otp = generateOTP()
  await storeOTP(email, otp)
  await sendAdminOTPEmail(email, otp, admin.first_name || undefined)
  await recordSendOtp(email)
  return NextResponse.json({ message: 'A verification code has been sent to your email.', nextCooldown: rate.nextCooldown })
}

async function emailVerify(request: NextRequest, body: { email?: unknown; code?: unknown }) {
  const email = typeof body.email === 'string' ? body.email.trim() : ''
  const code = typeof body.code === 'string' ? body.code.trim() : ''
  if (!email || !code) return NextResponse.json({ error: 'Email and code are required' }, { status: 400 })
  // Same local convenience as the admin login; never in production.
  const devBypass = process.env.NODE_ENV !== 'production' && code === (process.env.ADMIN_DEV_OTP || '000000')
  if (!devBypass) {
    const r = await verifyOTP(email, code)
    if (!r.valid) return NextResponse.json({ error: r.message || 'Invalid or expired code' }, { status: 401 })
  }
  const admin = await resolveAdminByEmail(email)
  if (!admin) return NextResponse.json({ error: 'Invalid or expired code' }, { status: 401 })
  const g = await ownerGate(request, admin)
  if (!g.ok) return NextResponse.json({ error: g.error }, { status: g.status })
  if (!devBypass) await deleteOTP(email)
  await resetSendOtpCounter(email).catch(() => {})
  return continueAfterIdentity(request, admin, { identity: 'email_otp', certCN: g.certCN, surface: 'controller' })
}

async function controllerAdmin(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  return admin?.sessionId && (await isControllerSession(admin.sessionId)) ? admin : null
}

export async function POST(request: NextRequest, ctx: Ctx) {
  const { action } = await ctx.params
  try {
    const body = await request.json().catch(() => ({}))
    switch (action) {
      case 'email-start':
        return await emailStart(request, body)
      case 'email-verify':
        return await emailVerify(request, body)
      case 'passkey':
        return await passkeyIdentity(request, body, 'controller', admin => ownerGate(request, admin))
      case 'verify':
        return await verifySecondFactorCode(request, { ...body, method: 'totp' }, 'controller')
      case 'verify-passkey':
        return await verifySecondFactorPasskey(request, body, 'controller')
      case 'step-up': {
        const admin = await controllerAdmin(request)
        if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        return await stepUpVerify(request, admin, body, 'controller')
      }
      default:
        return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const { action } = await ctx.params
  if (action !== 'step-up') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const admin = await controllerAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return stepUpChallenge(request, admin, 'controller')
}
