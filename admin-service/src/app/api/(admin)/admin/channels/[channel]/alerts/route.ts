import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { CHANNEL_INFO, type Channel } from '@/lib/channels/types'
import { hasScope } from '@/lib/auth/scopes'
import { channelAdmin, readJson } from '@/lib/channels/route'
import { getAlertEmails, getRuleConfig, listChannelAlerts, mergeRuleConfig, saveRuleSettings } from '@/lib/channels/alerts-engine'
import { parseChannel, ruleSetFor } from '@/lib/channels/registry'
import { channelScopes, sharedRouteSpecs } from '@/lib/marketplace/channels'

export const dynamic = 'force-dynamic'

// Literal write scopes (the scope audit reads them from this file).
const WRITE_SCOPE = {
  gmc: 'merchant_sync:write',
  amazon: 'amazon:write',
  amazon_ads: 'amazon_ads:write',
  meta_ads: 'meta_ads:write',
  social: 'social:write',
  razorpay: 'financial:write',
  myntra: 'myntra:write',
  ajio: 'ajio:write',
  flipkart: 'flipkart:write',
  myntra_ads: 'myntra_ads:write',
  ajio_ads: 'ajio_ads:write',
  flipkart_ads: 'flipkart_ads:write',
  ...Object.fromEntries(sharedRouteSpecs().map(c => [c.id, channelScopes(c.id).write])),
} as Record<Channel, string>

type Ctx = { params: Promise<{ channel: string }> }

export async function GET(request: NextRequest, { params }: Ctx) {
  const channel = parseChannel((await params).channel)
  if (!channel) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.channels.unknownChannel') }, { status: 404 })
  }
  const admin = await channelAdmin(request, CHANNEL_INFO[channel].readScope, CHANNEL_INFO[channel].label)
  if (admin instanceof NextResponse) return admin
  const rs = await ruleSetFor(channel)
  const [alerts, config, emails] = await Promise.all([listChannelAlerts(channel), rs ? getRuleConfig(rs) : null, getAlertEmails(channel)])
  return NextResponse.json({ alerts, config, labels: rs?.labels ?? {}, emails })
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const channel = parseChannel((await params).channel)
  if (!channel) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.channels.unknownChannel') }, { status: 404 })
  }
  const admin = await channelAdmin(request, CHANNEL_INFO[channel].readScope, CHANNEL_INFO[channel].label)
  if (admin instanceof NextResponse) return admin
  if (!hasScope(admin.role, admin.scopes, WRITE_SCOPE[channel])) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  const rs = await ruleSetFor(channel)
  if (!rs) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.channels.noAlertRules') }, { status: 404 })
  }
  const body = await readJson(request)
  const parsed = rs.schema.safeParse(mergeRuleConfig(rs, JSON.stringify(body?.config ?? {})))
  if (!parsed.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.channels.invalidAlertSettings') }, { status: 400 })
  }
  await saveRuleSettings(channel, parsed.data, body?.emails !== false)
  return NextResponse.json({ ok: true, config: parsed.data })
}
