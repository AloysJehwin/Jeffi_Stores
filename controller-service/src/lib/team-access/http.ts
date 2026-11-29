import { NextResponse, type NextRequest } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import type { ControllerScope } from '@/lib/controller-auth/roles'
import type { ControllerSession } from '@/lib/controller-auth/sessions'
import { TeamError } from './errors'

/** A controller API handler: the member with this scope (writes also need a fresh step-up), errors as { error }. */
export async function controllerRoute(req: NextRequest, scope: ControllerScope | null, fn: (s: ControllerSession) => Promise<unknown>): Promise<NextResponse> {
  const s = await requireController(req, scope)
  if (s instanceof NextResponse) return s
  try {
    const out = await fn(s)
    return out instanceof NextResponse ? out : NextResponse.json(out)
  } catch (err) {
    if (err instanceof TeamError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[controller]', req.nextUrl.pathname, (err as Error)?.message)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export const body = async (req: Request): Promise<Record<string, unknown>> => ((await req.json().catch(() => null)) || {}) as Record<string, unknown>
