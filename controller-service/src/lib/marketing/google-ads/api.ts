import { NextResponse } from 'next/server'
import type { ZodError } from 'zod'
import type { ControllerSession } from '@/lib/controller-auth/sessions'
import type { ChangeActor } from '@/lib/google-ads/mutate'
import { adsErrorResponse } from '@/lib/google-ads/manage-route'
import { EcomAdsInputError } from './campaigns'

// Shared by the Marketing > Google Ads routes.

export const actorOf = (me: ControllerSession): ChangeActor => ({ adminId: me.userId, email: me.email })

export function invalid(err: ZodError): NextResponse {
  const issue = err.issues[0]
  return NextResponse.json({ error: issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid request' }, { status: 400 })
}

export function ecomAdsError(e: unknown): NextResponse {
  if (e instanceof EcomAdsInputError) return NextResponse.json({ error: e.message, ...e.extra }, { status: e.status })
  return adsErrorResponse(e)
}
