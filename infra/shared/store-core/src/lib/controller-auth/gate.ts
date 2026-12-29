import { NextResponse, type NextRequest } from 'next/server'
import { queryOne } from '@/lib/shared/db'
import { isControllerHost } from '@/lib/tenancy/admin-host'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import type { ControllerActor } from '@/lib/auth/controller-access'
import { apiRefusal, hasControllerScope, isReadMethod, type ControllerScope } from '@/lib/controller-auth/roles'
import { controllerStepUpFresh, resolveControllerSession, type ControllerSession } from '@/lib/controller-auth/sessions'

// The controller gate after sign-in: the member's effective scopes and step-ups. No 'server-only' here: middleware loads it.

export const CONTROLLER_SID = 'controller_sid'

export function actorOf(s: ControllerSession): ControllerActor {
  return { userId: s.userId, email: s.email, name: s.name, role: s.role, scopes: s.scopes, preset: s.preset, sessionId: s.sessionId, stepUpAt: s.stepUpAt, methods: s.methods }
}

/** The passkey (on this host) and authenticator a member can confirm with. */
export async function stepUpMethodsFor(userId: string, host: string): Promise<Array<'passkey' | 'totp'>> {
  const rpID = host.split(',')[0].trim().toLowerCase().replace(/:\d+$/, '')
  const r = await queryOne<{ passkeys: number | string; totp: boolean }>(
    `SELECT (SELECT count(*)::int FROM controller_passkeys p WHERE p.user_id = u.id AND p.rp_id = $2) AS passkeys, (u.totp_secret_enc IS NOT NULL) AS totp
       FROM controller_users u WHERE u.id = $1`,
    [userId, rpID]
  ).catch(() => null)
  return [...(Number(r?.passkeys) ? (['passkey'] as const) : []), ...(r?.totp ? (['totp'] as const) : [])]
}

/** Any change on the controller needs a passkey or authenticator confirmation within the last 15 minutes. */
export async function controllerStepUpVerdict(s: Pick<ControllerSession, 'userId' | 'stepUpAt'>, method: string, host: string): Promise<{ status: 403; body: Record<string, unknown> } | null> {
  if (isReadMethod(method) || controllerStepUpFresh(s)) return null
  return { status: 403, body: { error: 'Confirm it’s you to continue.', step_up_required: true, methods: await stepUpMethodsFor(s.userId, host) } }
}

const hostOf = (req: Request) => req.headers.get('x-forwarded-host') || req.headers.get('host') || ''

export async function controllerSessionOf(req: NextRequest, opts?: { touch?: boolean }): Promise<ControllerSession | null> {
  return resolveControllerSession(req.cookies.get(CONTROLLER_SID)?.value, extractSessionSignals(req), opts)
}

/** For controller API handlers: the signed-in member with this scope (and, for writes, a fresh step-up), or the error
 *  response. Middleware has already checked the same; this keeps each handler safe on its own. */
export async function requireController(req: NextRequest, scope?: ControllerScope | null): Promise<ControllerSession | NextResponse> {
  const s = await controllerSessionOf(req)
  if (!s) return NextResponse.json({ error: 'Sign in to the controller.' }, { status: 401 })
  const need = scope === undefined ? apiRefusal(s, req.nextUrl.pathname, req.method) : scope && !hasControllerScope(s, scope) ? scope : null
  if (need) return NextResponse.json({ error: 'Your controller role does not include this.' }, { status: 403 })
  const step = await controllerStepUpVerdict(s, req.method, hostOf(req))
  if (step) return NextResponse.json(step.body, { status: step.status })
  return s
}

/** Admin-API handlers shared with the store admin call this first: on controller.<root> only, the member's area scope and
 *  step-up (a 401/403 response); anywhere else null. Keeps each handler safe on its own, with the same answer middleware gives. */
export async function controllerHostRefusal(req: NextRequest): Promise<NextResponse | null> {
  if (!onControllerHost(req)) return null
  const s = await requireController(req)
  return s instanceof NextResponse ? s : null
}

/** The request came in on controller.<root>: the only host where platform configuration may change. */
export function onControllerHost(req: NextRequest): boolean {
  let host = ''
  try {
    host = hostOf(req).split(',')[0].trim() || req.nextUrl?.hostname || ''
  } catch {}
  return isControllerHost(host)
}
