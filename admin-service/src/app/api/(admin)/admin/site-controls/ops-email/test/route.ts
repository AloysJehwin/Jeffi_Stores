import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { getRedisClient } from '@/lib/shared/redis'
import { getCurrentTenantId } from '@/lib/tenancy/tenant-context'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { briefingFromAsync } from '@/lib/shared/daily-briefing'
import { parseOpsEmailInput } from '@/lib/shared/ops-email-config'
import { buildOpsEmail, loadOpsEmail } from '@/lib/shared/ops-email'
import { mailFor } from '@/lib/email/recipient'

export const dynamic = 'force-dynamic'
export const maxDuration = 180

// Sends the daily email, as the unsaved settings would, to the admin trying it (with the real
// attachments and AI headline). Once a minute per admin; the daily send is not affected.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'settings:write')
  if (admin instanceof NextResponse) return admin
  const body = await request.json().catch(() => null)
  const parsed = parseOpsEmailInput(body?.config)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const me = await queryOne<{ email: string | null }>(
    `SELECT u.email FROM admins a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = $1`,
    [admin.adminId]
  )
  if (!me?.email) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.siteControls.noAccountEmail') }, { status: 400 })
  }
  const key = `opsemail:test:${getCurrentTenantId() ?? 'platform'}:${admin.adminId}`
  const free = await getRedisClient().set(key, '1', 'EX', 60, 'NX').catch(() => 'OK')
  if (!free) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.siteControls.waitBeforeTest') }, { status: 429 })
  }

  const { planHas } = await loadOpsEmail()
  const mail = await buildOpsEmail({ cfg: parsed.value, planHas }, { ai: planHas('agent:read'), attachments: true })
  const m = await mailFor('email.briefing', { kind: 'staff', email: me.email })
  const { subject, html } = m.locale === 'en' ? mail : mail.render(m)
  try {
    await sendAuditedMail({
      from: await briefingFromAsync(),
      to: me.email,
      subject: `[Test] ${subject}`,
      html,
      attachments: mail.attachments,
      kind: 'daily_briefing',
      locale: m.locale,
    })
  } catch (err) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: err instanceof Error ? err.message : t('api.siteControls.testSendFailed') }, { status: 502 })
  }
  return NextResponse.json({ sentTo: me.email, note: mail.note })
}
