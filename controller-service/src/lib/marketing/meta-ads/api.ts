import { NextResponse } from 'next/server'
import type { ZodError } from 'zod'
import type { ControllerSession } from '@/lib/controller-auth/sessions'
import type { ChangeActor } from '@/lib/channels/types'
import { IntegrationNotConnectedError } from '@/lib/integrations/resolve'
import { MetaApiError } from '@/lib/meta-ads/client'

// Shared by the Marketing > Meta Ads routes.

export class EcomMetaInputError extends Error {
  constructor(
    message: string,
    public status = 400,
    public extra: Record<string, unknown> = {}
  ) {
    super(message)
    this.name = 'EcomMetaInputError'
  }
}

export const actorOf = (me: ControllerSession): ChangeActor => ({ adminId: me.userId, email: me.email })

export function invalid(err: ZodError): NextResponse {
  const issue = err.issues[0]
  return NextResponse.json({ error: issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid request' }, { status: 400 })
}

export function metaAdsError(e: unknown): NextResponse {
  if (e instanceof EcomMetaInputError) return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status })
  if (e instanceof IntegrationNotConnectedError) return NextResponse.json({ error: 'Connect a Meta ad account first.' }, { status: 409 })
  if (e instanceof MetaApiError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.httpStatus >= 500 ? 502 : 400 })
  console.error('[ecom-meta-ads] request failed', e)
  return NextResponse.json({ error: String((e as any)?.message ?? 'Request failed').slice(0, 300) }, { status: 500 })
}
