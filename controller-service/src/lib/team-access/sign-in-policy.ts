import { controllerAudit } from '@/lib/controller-auth/audit'
import type { ControllerSession } from '@/lib/controller-auth/sessions'
import { DEFAULT_ADMIN_POLICY, saveAuthPolicy, storedAuthPolicyRow } from '@/lib/auth/admin-factors'
import type { AuthPolicy } from '@/lib/auth/factors'

// The admin sign-in policy every store's admin panel follows (one row in the control plane). The controller's own
// sign-in is fixed: a passkey or authenticator code at every sign-in, a fresh one for any change.

export interface SignInPolicyView {
  policy: AuthPolicy
  /** false = nobody has saved one yet, so the defaults apply. */
  customised: boolean
  updatedAt: string | null
}

export async function readSignInPolicy(): Promise<SignInPolicyView> {
  const row = await storedAuthPolicyRow('admin')
  return { policy: row?.policy ?? DEFAULT_ADMIN_POLICY, customised: !!row, updatedAt: row?.updatedAt ?? null }
}

export async function writeSignInPolicy(actor: ControllerSession, raw: unknown, req: Request): Promise<SignInPolicyView> {
  const before = await readSignInPolicy()
  const policy = await saveAuthPolicy('admin', raw, actor.userId)
  void controllerAudit({
    actorId: actor.userId,
    actorEmail: actor.email,
    action: 'sign_in_policy_updated',
    entityType: 'auth_policy',
    entityId: 'admin',
    summary: 'Changed the admin sign-in policy for every store',
    metadata: { before: before.policy, after: policy },
    request: req,
  })
  return { policy, customised: true, updatedAt: new Date().toISOString() }
}
