import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { z } from 'zod'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope, isPlatformAdmin } from '@/lib/auth/scopes'
import { parseBody } from '@/lib/shared/validate'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import {
  NumberCrossingError, PLATFORM_TENANT_ID, audiencesFor, deleteTenantSender, invalidateTenantSenders, isSenderAudience, listTenantSenders, saveTenantSender,
} from '@/lib/messaging/tenant-senders'
import { FlagshipSenderPutSchema } from '@/lib/messaging/sender-schema'

export const dynamic = 'force-dynamic'

// The flagship's own numbers (controller Providers → Numbers): customer-facing (shoppers), admin-facing (staff), the ecom
// portal's (store owners), the API service's and Team WhatsApp, per channel. A number that would cross roles is refused (409). Only the controller (a controller session), for the flagship. A store's numbers are
// set by the platform in the controller's ecom pages; the store sees them read-only. No account keys are accepted.

const Channel = z.enum(['sms', 'whatsapp'])

type Params = { params: Promise<{ channel: string }> }

async function gate(request: NextRequest, { params }: Params) {
  const admin = await authenticateAdmin(request)
  if (!admin) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
  }
  if (!isPlatformAdmin(admin.role) || !hasScope(admin.role, admin.scopes, 'settings:write')) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.numbers.controllerOnly') }, { status: 403 })
  }
  const tenantId = await billingTenantId().catch(() => null)
  if (!tenantId) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.numbers.storeUnavailable') }, { status: 503 })
  }
  if (tenantId !== PLATFORM_TENANT_ID) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.numbers.assignedByPlatform') }, { status: 403 })
  }
  const channel = Channel.safeParse((await params).channel)
  if (!channel.success) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.numbers.unknownChannel') }, { status: 400 })
  }
  const audience = request.nextUrl.searchParams.get('audience') || 'customer'
  if (!isSenderAudience(audience) || !audiencesFor(PLATFORM_TENANT_ID).includes(audience)) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.numbers.unknownAudience') }, { status: 400 })
  }
  return { admin, channel: channel.data, audience }
}

async function state(channel: 'sms' | 'whatsapp', audience: string) {
  invalidateTenantSenders(PLATFORM_TENANT_ID)
  const senders = await listTenantSenders(PLATFORM_TENANT_ID)
  return { sender: senders.find(s => s.channel === channel && s.audience === audience) ?? null }
}

export async function GET(request: NextRequest, ctx: Params) {
  const g = await gate(request, ctx)
  if (g instanceof NextResponse) return g
  return NextResponse.json(await state(g.channel, g.audience))
}

export async function PUT(request: NextRequest, ctx: Params) {
  const g = await gate(request, ctx)
  if (g instanceof NextResponse) return g
  const parsed = parseBody(FlagshipSenderPutSchema, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const { provider, sender, config } = parsed.data
  if (provider === 'aws' && g.channel === 'whatsapp' && !(config as Record<string, string | undefined>).whatsapp_phone_number_id) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.numbers.awsPhoneNumberId') }, { status: 400 })
  }
  try {
    await saveTenantSender({ tenantId: PLATFORM_TENANT_ID, channel: g.channel, audience: g.audience, provider, sender, config, createdBy: g.admin.adminId })
  } catch (e: any) {
    if (e instanceof NumberCrossingError) return NextResponse.json({ error: e.message, code: e.code }, { status: 409 })
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: e?.message || t('api.settings.numbers.saveFailed') }, { status: 400 })
  }
  return NextResponse.json(await state(g.channel, g.audience))
}

export async function DELETE(request: NextRequest, ctx: Params) {
  const g = await gate(request, ctx)
  if (g instanceof NextResponse) return g
  await deleteTenantSender(PLATFORM_TENANT_ID, g.channel, g.audience)
  return NextResponse.json(await state(g.channel, g.audience))
}
