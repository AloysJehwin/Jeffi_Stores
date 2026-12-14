import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { saveTenantSocialAccount, deleteTenantSocialAccount } from '@/lib/tenant-registry'
import { getPageInfo } from '@/lib/catalog/meta'
import { encryptToken } from '@/lib/crypto/token-cipher'
import { unsubscribeMetaPage } from '@/lib/social/meta-connect'
import { socialCredentialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'

// Manual Meta connection: the store admin pastes a Page id + Page access token (e.g. from Graph API
// Explorer / a system user) instead of using Facebook Login. The token is checked against the Page
// before it is stored, and the linked IG business account is read from the Page unless given.

// The schema's messages are keys, worded at the response.
const Body = z.object({
  page_id: z
    .string()
    .trim()
    .regex(/^\d{5,25}$/, 'pageIdNumeric'),
  access_token: z.string().trim().min(20, 'pasteToken'),
  ig_user_id: z
    .string()
    .trim()
    .regex(/^\d{5,25}$/, 'instagramIdNumeric')
    .optional()
    .or(z.literal('')),
})

async function gate(request: NextRequest) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return { error: admin }
  return { tenantId: await socialCredentialOwner(admin) }
}

export async function POST(request: NextRequest) {
  const g = await gate(request)
  if ('error' in g) return g.error
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    const worded: Record<string, string> = {
      pageIdNumeric: t('api.social.pageIdNumeric'),
      pasteToken: t('api.social.pasteToken'),
      instagramIdNumeric: t('api.social.instagramIdNumeric'),
    }
    const message = parsed.error.issues[0]?.message ?? ''
    return NextResponse.json({ error: worded[message] ?? message }, { status: 400 })
  }
  const { page_id, access_token } = parsed.data

  let page
  try {
    page = await getPageInfo(page_id, access_token)
  } catch (e: any) {
    const t = await getTranslations('admin.core')
    return NextResponse.json(
      { error: t('api.social.tokenRejected', { reason: String(e?.message || e).slice(0, 200) }) },
      { status: 400 }
    )
  }
  if (page.pageId !== page_id) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.social.tokenWrongPage') }, { status: 400 })
  }
  const igUserId = parsed.data.ig_user_id || page.igUserId

  const base = {
    tenantId: g.tenantId,
    pageId: page.pageId,
    pageName: page.pageName,
    accessTokenEnc: encryptToken(access_token),
    tokenExpiry: null,
  }
  await saveTenantSocialAccount({ ...base, provider: 'facebook' })
  if (igUserId) await saveTenantSocialAccount({ ...base, provider: 'instagram', igUserId })
  else await deleteTenantSocialAccount(g.tenantId, 'instagram')

  return NextResponse.json({ ok: true, page_name: page.pageName, instagram: !!igUserId })
}

export async function DELETE(request: NextRequest) {
  const g = await gate(request)
  if ('error' in g) return g.error
  await unsubscribeMetaPage(g.tenantId).catch(() => {})
  await deleteTenantSocialAccount(g.tenantId)
  return NextResponse.json({ ok: true })
}
