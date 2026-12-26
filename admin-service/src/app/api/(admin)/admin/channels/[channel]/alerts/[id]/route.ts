import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { CHANNEL_INFO, type Channel } from '@/lib/channels/types'
import { hasScope } from '@/lib/auth/scopes'
import { channelAdmin } from '@/lib/channels/route'
import { dismissChannelAlert } from '@/lib/channels/alerts-engine'
import { parseChannel } from '@/lib/channels/registry'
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

/** Dismiss an open alert; it stays dismissed until the condition clears and comes back. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ channel: string; id: string }> }) {
  const p = await params
  const channel = parseChannel(p.channel)
  if (!channel || !/^\d+$/.test(p.id)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.notFound') }, { status: 404 })
  }
  const admin = await channelAdmin(request, CHANNEL_INFO[channel].readScope, CHANNEL_INFO[channel].label)
  if (admin instanceof NextResponse) return admin
  if (!hasScope(admin.role, admin.scopes, WRITE_SCOPE[channel])) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
  }
  const ok = await dismissChannelAlert(channel, p.id, admin.email ?? null)
  if (ok) return NextResponse.json({ ok: true })
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.channels.alertNotOpen') }, { status: 404 })
}
