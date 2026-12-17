import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { credentialOwnerId, isPlatformOwner } from '@/lib/integrations/owner'
import { oauthRedirectUri } from '@/lib/integrations/oauth'
import { storeBaseUrlAsync } from '@/lib/catalog/brand'
import { readJson } from '@/lib/channels/route'
import { deleteOwnMetaApp, readOwnMetaApp, saveOwnMetaApp, verifyMetaApp } from '@/lib/catalog/meta'

export const dynamic = 'force-dynamic'

// A store's own Meta app, used for Social Posts and Meta Ads sign-in instead of the platform's. Both
// features share it, so either feature's scope manages it. The secret is never returned. The platform
// owner has none to manage: the platform's app comes from the secret stores only.

async function gate(request: NextRequest, write: boolean): Promise<NextResponse | { tenantId: string }> {
  const admin = await requireAdminScope(request, null)
  if (admin instanceof NextResponse) return admin
  const has = (s: string) => hasScope(admin.role, admin.scopes || [], s)
  const ok = (write
    ? hasScope(admin.role, admin.scopes || [], 'social:write') || hasScope(admin.role, admin.scopes || [], 'meta_ads:write')
    : has('social:read') || has('meta_ads:read')) && has(write ? 'credentials:write' : 'credentials:read')
  if (!ok) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  const tenantId = await credentialOwnerId()
  if (write && isPlatformOwner(tenantId)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.integrations.platformApp') }, { status: 403 })
  }
  return { tenantId }
}

export async function GET(request: NextRequest) {
  const g = await gate(request, false)
  if (g instanceof NextResponse) return g
  const own = await readOwnMetaApp(g.tenantId)
  const store = await storeBaseUrlAsync()
  const app = own ? `?app=${own.appId}` : ''
  return NextResponse.json({
    own: !!own,
    ...(own
      ? { appId: own.appId, loginConfigId: own.loginConfigId ?? null, adsLoginConfigId: own.adsLoginConfigId ?? null }
      : {}),
    redirectUris: [oauthRedirectUri('meta'), oauthRedirectUri('meta_ads')],
    deauthorizeUrl: `${store}/api/meta/deauthorize${app}`,
    dataDeletionUrl: `${store}/api/meta/data-deletion${app}`,
  })
}

// Our zod messages are catalog keys, translated at the response.
const ISSUE_KEYS = ['metaId', 'appSecret'] as const

const id = z.string().trim().regex(/^\d{5,25}$/, 'metaId')
const Body = z.object({
  appId: id,
  appSecret: z.string().trim().min(16, 'appSecret').max(128).optional().or(z.literal('')),
  loginConfigId: id.optional().or(z.literal('')),
  adsLoginConfigId: id.optional().or(z.literal('')),
})

/** Save the app after checking the id and secret with Meta. Leaving the secret blank keeps the saved one. */
export async function POST(request: NextRequest) {
  const g = await gate(request, true)
  if (g instanceof NextResponse) return g
  const parsed = Body.safeParse(await readJson(request))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    const issue = parsed.error.issues[0]?.message
    const key = ISSUE_KEYS.find(k => k === issue)
    // i18n-keys: admin.core.api.integrations.issues.*
    const error = key ? t(`api.integrations.issues.${key}`) : (issue ?? t('api.common.invalidRequest'))
    return NextResponse.json({ error }, { status: 400 })
  }
  const b = parsed.data
  const current = await readOwnMetaApp(g.tenantId)
  const appSecret = b.appSecret || (current?.appId === b.appId ? current.appSecret : '')
  if (!appSecret) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.integrations.issues.appSecret') }, { status: 400 })
  }
  try {
    await verifyMetaApp(b.appId, appSecret)
  } catch (e: any) {
    const t = await getTranslations('admin.core')
    const reason = String(e?.message ?? e).slice(0, 200)
    return NextResponse.json({ error: t('api.integrations.metaRejected', { reason }) }, { status: 400 })
  }
  await saveOwnMetaApp(g.tenantId, {
    appId: b.appId,
    appSecret,
    loginConfigId: b.loginConfigId || null,
    adsLoginConfigId: b.adsLoginConfigId || null,
  })
  return NextResponse.json({ ok: true, own: true, appId: b.appId })
}

export async function DELETE(request: NextRequest) {
  const g = await gate(request, true)
  if (g instanceof NextResponse) return g
  await deleteOwnMetaApp(g.tenantId)
  return NextResponse.json({ ok: true })
}
