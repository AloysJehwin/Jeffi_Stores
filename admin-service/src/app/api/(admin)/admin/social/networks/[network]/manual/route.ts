import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { readJson } from '@/lib/channels/route'
import { saveNetworkAccount, type StoredTokens } from '@/lib/social/accounts'
import { NETWORKS, providerFor, type Network } from '@/lib/social/providers'
import { gbpQuotaHint } from '@/lib/social/providers/gbp'
import { socialOwner } from '@/lib/social/owner'
import { NETWORK_APP_FAMILY, platformAppAllowed } from '@/lib/integrations/own-apps'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ network: string }> }

// Without a known expiry, a token that comes with a refresh token is renewed within the hour.
const ASSUMED_LIFETIME_MS = 50 * 60_000

const str = (v: unknown, max = 4096) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

function manualNetwork(v: string): Network | null {
  if (v === 'facebook' || v === 'instagram') return null
  return (NETWORKS as readonly string[]).includes(v) && providerFor(v as Network).oauth ? (v as Network) : null
}

// Credentials entered by hand (a token from the network's own tools, optionally with the store's
// own app so it can be refreshed). Saved connected; the target is checked when the token can list.
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const network = manualNetwork((await params).network)
  if (!network) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.social.unknownNetwork') }, { status: 404 })
  }
  const body = await readJson(request)
  const accessToken = str(body?.accessToken, 8192)
  const refreshToken = str(body?.refreshToken, 8192)
  const clientId = str(body?.clientId, 512)
  const clientSecret = str(body?.clientSecret, 512)
  const targetId = str(body?.targetId, 512)
  const targetName = str(body?.targetName, 200)
  if (!accessToken) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.social.enterAccessToken') }, { status: 400 })
  }
  if (!targetId) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.social.enterTargetId') }, { status: 400 })
  }
  if (!!clientId !== !!clientSecret) {
    const tk = await getTranslations('admin.core')
    return NextResponse.json({ error: tk('api.social.clientPair') }, { status: 400 })
  }

  const oauth = providerFor(network).oauth!
  const label = providerFor(network).label
  const warnings: string[] = []
  let name = targetName || null
  try {
    const targets = await oauth.listTargets(accessToken)
    const hit = targets.find(t => t.id === targetId)
    if (!hit) {
      const known = targets.map(t => `${t.name} (${t.id})`).join(', ')
      const tk = await getTranslations('admin.core')
      return NextResponse.json(
        { error: known ? tk('api.social.targetUnreachableList', { targetId, targets: known }) : tk('api.social.targetUnreachableNone', { targetId }) },
        { status: 400 }
      )
    }
    name = targetName || hit.name
  } catch (e: any) {
    const tk = await getTranslations('admin.core')
    const msg = String(e?.message ?? e ?? tk('api.social.checkTokenFailed'))
    const hint = network === 'gbp' ? gbpQuotaHint(msg) : null
    warnings.push(`${tk('api.social.savedUnchecked', { network: label, reason: msg })}${hint ? ` ${hint}` : ''}`)
  }

  const owner = await socialOwner(admin)
  const canRefresh = !!refreshToken && (!!clientId || (oauth.env.every(k => !!process.env[k]) && platformAppAllowed(owner, NETWORK_APP_FAMILY[network as keyof typeof NETWORK_APP_FAMILY])))
  if (refreshToken && !canRefresh) {
    const tk = await getTranslations('admin.core')
    warnings.push(tk('api.social.cannotRefresh'))
  }

  const extra: Record<string, string> = { via: 'manual' }
  if (clientId) Object.assign(extra, { clientId, clientSecret })
  const tokens: StoredTokens = {
    accessToken,
    refreshToken: refreshToken || null,
    expiresAt: canRefresh ? new Date(Date.now() + ASSUMED_LIFETIME_MS).toISOString() : null,
    extra,
  }
  // The id stands in for a missing name so an earlier target's name is not kept.
  const target = { id: targetId, name: name ?? targetId }
  await saveNetworkAccount(owner, network, tokens, target)
  return NextResponse.json({ ok: true, target, ...(warnings.length ? { warning: warnings.join(' ') } : {}) })
}
