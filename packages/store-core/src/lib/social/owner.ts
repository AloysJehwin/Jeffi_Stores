import { NextResponse, type NextRequest } from 'next/server'
import type { AdminJWTPayload } from '@/lib/auth/jwt'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { isControllerHost } from '@/lib/tenancy/admin-host'
import { controllerBaseUrl } from '@/lib/controller-auth/emails'
import { adminReturnBase, tenantAdminBase } from '@/lib/integrations/oauth'
import type { AdminOAuthState } from '@/lib/shared/oauth-state'
import { ECOM_SOCIAL_PATH } from './surface'
import { ECOM_SOCIAL_OWNER } from './owner-id'

// ecom.jeffistores.in's own accounts, posts, library, insights and inbox: a fixed owner id that is no tenant,
// passed wherever a store passes its tenant id. Only a controller member acts for it.
export { ECOM_SOCIAL_OWNER }
export const isEcomSocialOwner = (id: string | null | undefined) => id === ECOM_SOCIAL_OWNER

type Caller = Pick<AdminJWTPayload, 'controller'>

/** Owner of posts, inbox, templates and recurring posts: ecom for a controller member, else the store (null = flagship). */
export async function socialOwner(admin: Caller): Promise<string | null> {
  return admin.controller ? ECOM_SOCIAL_OWNER : resolveTenantId()
}

/** Owner of connected accounts: ecom for a controller member, else the store's credential owner. */
export async function socialCredentialOwner(admin: Caller): Promise<string> {
  return admin.controller ? ECOM_SOCIAL_OWNER : credentialOwnerId()
}


/** Product-only routes (catalog, product tags, creators) have nothing of ecom's to act on. */
export const notForEcom = () => NextResponse.json({ error: 'not_available' }, { status: 404 })

/** The controller page an ecom sign-in returns to: the origin it started on when that is the controller. */
export function ecomSocialReturn(returnBase: string | undefined): string {
  let base = controllerBaseUrl()
  try {
    if (returnBase && isControllerHost(new URL(returnBase).hostname)) base = new URL(returnBase).origin
  } catch {}
  return `${base}${ECOM_SOCIAL_PATH}`
}

type Req = Pick<NextRequest, 'headers' | 'nextUrl'>

/** A connect's return: base for the signed state, page for the redirects (the store's Social posts, or the controller's). */
export async function socialReturn(admin: Caller, request: Req): Promise<{ base: string; page: string }> {
  if (!admin.controller) {
    const base = await adminReturnBase(request)
    return { base, page: `${base}/social-posts` }
  }
  const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(',')[0].trim()
  const page = ecomSocialReturn(`${/(^|\.)localhost(:\d+)?$/.test(host) ? request.nextUrl.protocol : 'https:'}//${host}`)
  return { base: new URL(page).origin, page }
}

/** A callback's return page for its signed state. */
export async function socialCallbackPage(state: AdminOAuthState | null): Promise<string> {
  return isEcomSocialOwner(state?.tenantId) ? ecomSocialReturn(state?.returnBase) : `${await tenantAdminBase(state)}/social-posts`
}
