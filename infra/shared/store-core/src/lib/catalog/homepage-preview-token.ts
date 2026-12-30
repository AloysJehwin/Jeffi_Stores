import { SignJWT, jwtVerify } from 'jose'
import type { HomepageAudience } from '@/lib/catalog/homepage-sections'
import { markPreviewRequest } from '@/lib/i18n/content/preview-scope'

// The admin preview opens the storefront (another app, another host) with `?preview=<token>`: a
// short-lived HS256 token over the shared JWT_SECRET naming the draft, since the admin's session
// cookie never reaches the store's host. Only a settings:write admin can mint one.

const TYPE = 'homepage_preview'
const TTL = '4h'

export interface HomepagePreviewClaims {
  draftId: string
  audience: HomepageAudience
  /** `site`: a Site Builder draft (site_drafts); otherwise a homepage draft. */
  kind?: 'homepage' | 'site'
}

const secret = () => new TextEncoder().encode(process.env.JWT_SECRET || '')

export async function signHomepagePreviewToken(claims: HomepagePreviewClaims): Promise<string> {
  return new SignJWT({ type: TYPE, draftId: claims.draftId, audience: claims.audience, kind: claims.kind ?? 'homepage' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(TTL)
    .sign(secret())
}

export async function verifyHomepagePreviewToken(token: string | null | undefined): Promise<HomepagePreviewClaims | null> {
  if (!token || !process.env.JWT_SECRET) return null
  try {
    const { payload } = await jwtVerify(token, secret())
    if (payload.type !== TYPE || typeof payload.draftId !== 'string') return null
    // The rest of this render shows the draft in the store's own words.
    markPreviewRequest()
    return {
      draftId: payload.draftId,
      audience: payload.audience === 'business' ? 'business' : 'store',
      kind: payload.kind === 'site' ? 'site' : 'homepage',
    }
  } catch {
    return null
  }
}
