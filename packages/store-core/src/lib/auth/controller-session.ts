import { getAuthPolicy, loadFactorState } from '@/lib/auth/admin-factors'
import { sessionAuth, stepUpFresh } from '@/lib/auth/admin-session-auth'
import { stepUpMethods } from '@/lib/auth/factors'

// The controller API gate after the principal check: a session the controller's own sign-in issued, and a fresh
// step-up (passkey or authenticator code) for anything that changes state. null = allowed.
export async function controllerSessionVerdict(
  p: { adminId: string; sessionId?: string },
  method: string
): Promise<{ status: 401 | 403; body: Record<string, unknown> } | null> {
  const s = await sessionAuth(p.sessionId)
  if (s?.surface !== 'controller') return { status: 401, body: { error: 'Sign in to the controller.' } }
  const m = (method || 'GET').toUpperCase()
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return null
  const policy = await getAuthPolicy('controller')
  if (stepUpFresh(s, policy.stepUpMinutes)) return null
  const state = await loadFactorState(p.adminId)
  return { status: 403, body: { error: 'Confirm it’s you to continue.', step_up_required: true, methods: stepUpMethods(state, policy) } }
}
