import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/shared/validate'
import { supportGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'
import { tenantExists } from '@controller/lib/owner-support/store'
import { extendTrial, resendOwnerEmail, retryProvisioning, type ActionResult } from '@controller/lib/owner-support/actions'
import { MAX_TRIAL_EXTENSION_DAYS, RESENDABLE_EMAILS } from '@controller/lib/owner-support/types'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Tenant 360 actions. The controller host's middleware asks for a fresh step-up before any of these runs; each one
// is audited, refused ones included.

const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('resend_email'), email: z.enum(RESENDABLE_EMAILS) }),
  z.object({ action: z.literal('retry_provisioning'), fromStep: z.string().trim().min(1).max(64).optional() }),
  z.object({
    action: z.literal('extend_trial'),
    lineId: z.string().uuid(),
    days: z.number().int().min(1).max(MAX_TRIAL_EXTENSION_DAYS),
    reason: z.string().trim().min(3, 'Say why').max(300),
  }),
])

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const p = await supportGate(request, 'tenant_write')
  if (p instanceof NextResponse) return p
  const { id } = await params
  const parsed = parseBody(Action, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  if (!(await tenantExists(id))) return NextResponse.json({ ok: false, message: await controllerApi('storeNotFound') }, { status: 404 })
  const a = parsed.data

  let r: ActionResult
  try {
    r =
      a.action === 'resend_email'
        ? await resendOwnerEmail(id, a.email)
        : a.action === 'retry_provisioning'
          ? await retryProvisioning(id, a.fromStep)
          : await extendTrial(id, a.lineId, a.days)
  } catch (err) {
    r = { ok: false, message: err instanceof Error ? err.message.slice(0, 200) : 'The action failed' }
  }

  await auditSupport(
    p,
    {
      action: a.action === 'resend_email' ? 'send' : 'update',
      entityType: 'tenant',
      entityId: id,
      summary: `Tenant 360 ${a.action.replace(/_/g, ' ')}: ${r.message}`,
      metadata: { ...a, ok: r.ok, ...(r.ok && r.detail ? { detail: r.detail } : {}) },
    },
    request
  )
  return NextResponse.json({ ok: r.ok, message: r.message }, { status: r.ok ? 200 : 409 })
}
