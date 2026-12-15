import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import crypto from 'crypto'
import { requireAdminScope } from '@/lib/auth/jwt'
import { buildOAuthUrl, findMetaConfig, platformMetaAppIdInvalid } from '@/lib/catalog/meta'
import { signAdminState } from '@/lib/shared/oauth-state'
import { oauthRedirectUri } from '@/lib/integrations/oauth'
import { socialCredentialOwner, socialReturn } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

// Store-admin "Connect Facebook/Instagram". Signs a state carrying the tenant and the Meta app (the store's
// own, else the platform's) and sends the user to that app's Meta OAuth dialog, which returns to the fixed
// platform redirect URI. Both providers use the same Facebook Login flow (IG posts through the linked Page).
export async function GET(request: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const tenantId = await socialCredentialOwner(admin)

  const { provider } = await params
  if (provider !== 'facebook' && provider !== 'instagram') {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.social.unknownProvider') }, { status: 400 })
  }
  const cfg = await findMetaConfig(tenantId)
  const { base, page } = await socialReturn(admin, request)
  if (!cfg || !process.env.CRON_SECRET) {
    return NextResponse.redirect(`${page}?connected=0&provider=meta&error=${!cfg && platformMetaAppIdInvalid() ? 'invalid_app_id' : 'not_configured'}`)
  }

  const state = signAdminState({ tenantId, provider, nonce: crypto.randomBytes(8).toString('hex'), returnBase: base, metaApp: cfg.source })
  return NextResponse.redirect(buildOAuthUrl(cfg, oauthRedirectUri('meta'), state, 'social'))
}
