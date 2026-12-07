import { NextRequest, NextResponse } from 'next/server'
import {
  emailStart,
  emailVerify,
  onboardingName,
  onboardingPasskey,
  onboardingRecovery,
  onboardingState,
  onboardingTerms,
  onboardingTotp,
  googleIdentity,
  stepUpChallenge,
  stepUpVerify,
  verifyCode,
  verifyPasskey,
} from '@/lib/controller-auth/login'
import { controllerSessionOf } from '@/lib/controller-auth/gate'
import { reconcileNewlyActive } from '@controller/lib/team-access/provisioning/reconcile'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// controller.<root> sign-in and onboarding, on the controller's own identity (controller_users): nothing here reads
// store admins. Email code or Google, then a passkey or authenticator code every time; invited members onboard first.

type Ctx = { params: Promise<{ action: string }> }
type Body = Record<string, unknown>

const POSTS: Record<string, (req: NextRequest, body: Body) => Promise<NextResponse>> = {
  'email-start': emailStart,
  'email-verify': emailVerify,
  google: googleIdentity,
  verify: verifyCode,
  'verify-passkey': verifyPasskey,
  onboarding: onboardingState,
  'onboarding-name': onboardingName,
  'onboarding-passkey': onboardingPasskey,
  'onboarding-totp': onboardingTotp,
  'onboarding-recovery': onboardingRecovery,
  'onboarding-terms': onboardingTerms,
}

export async function POST(request: NextRequest, ctx: Ctx) {
  const { action } = await ctx.params
  try {
    const body = ((await request.json().catch(() => ({}))) || {}) as Body
    if (action === 'step-up') {
      const s = await controllerSessionOf(request)
      if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      return await stepUpVerify(request, s, body)
    }
    const handler = POSTS[action]
    if (!handler) return NextResponse.json({ error: await controllerApi('notFound') }, { status: 404 })
    const res = await handler(request, body)
    // Onboarding finished: the member is active, so their role's GitHub, Azure and AWS access follows.
    if (action === 'onboarding-terms' && res.ok) reconcileNewlyActive()
    return res
  } catch (err) {
    console.error('[controller-auth]', action, (err as Error)?.message)
    return NextResponse.json({ error: await controllerApi('internalServerError') }, { status: 500 })
  }
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const { action } = await ctx.params
  if (action === 'session') {
    // A tab checking in on its own: never counts as activity.
    const s = await controllerSessionOf(request, { touch: false })
    return s ? NextResponse.json({ deadlineAt: s.deadlineAt, role: s.role }) : NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  if (action !== 'step-up') return NextResponse.json({ error: await controllerApi('notFound') }, { status: 404 })
  const s = await controllerSessionOf(request)
  if (!s) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return stepUpChallenge(request, s)
}
