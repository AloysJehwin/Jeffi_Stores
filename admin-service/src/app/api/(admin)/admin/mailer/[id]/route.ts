import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany, queryCount } from '@/lib/shared/db'
import { actorOf, draftLockResponse, epochFrom, withDraftWrite } from '@/lib/admin/draft-locks'
import { deleteMailerMessage, discardReply } from '@/lib/admin/discard-rows'
import { adminApi } from '@/lib/i18n/api-text'
import { trackTranslations } from '@/lib/i18n/content/save'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { hasOffset, scheduledAtIn } from '../schedule-time'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'mailer:read'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const campaign = await queryOne('SELECT * FROM email_campaigns WHERE id = $1', [id])
  if (!campaign) return NextResponse.json({ error: await adminApi('notFound') }, { status: 404 })

  const { searchParams } = new URL(request.url)
  const logPage = Math.max(1, parseInt(searchParams.get('logPage') || '1', 10))
  const logPageSize = 50
  const [logs, logTotal] = await Promise.all([
    queryMany(
      'SELECT email, channel, to_address, status, error, sent_at FROM email_campaign_logs WHERE campaign_id = $1 ORDER BY sent_at DESC LIMIT $2 OFFSET $3',
      [id, logPageSize, (logPage - 1) * logPageSize]
    ),
    queryCount('SELECT COUNT(*) FROM email_campaign_logs WHERE campaign_id = $1', [id]),
  ])

  return NextResponse.json({ campaign, logs, logTotal, logPage, logPageSize })
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'mailer:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const campaign = await queryOne<{ status: string }>('SELECT status FROM email_campaigns WHERE id = $1', [id])
  if (!campaign) return NextResponse.json({ error: await adminApi('notFound') }, { status: 404 })
  if (campaign.status === 'sent' || campaign.status === 'sending') {
    return NextResponse.json({ error: 'Cannot edit a campaign that has been sent or is sending' }, { status: 400 })
  }

  const body = await request.json()
  const { title, template_key, subject, template_data, audience_type, audience_filter, channels } = body
  // The picker sends the store's wall clock: stored with the store zone's offset (../schedule-time.ts)
  const rawSched = body.scheduled_at as string | undefined | null
  const scheduled_at = rawSched
    ? hasOffset(rawSched)
      ? rawSched
      : scheduledAtIn(rawSched, await getStoreRegion().catch(() => INDIA_REGION))
    : rawSched === null
      ? null
      : undefined

  // A draft is written only by its lock holder (423 otherwise); scheduled/failed ones are not drafts.
  const actor = campaign.status === 'draft' ? actorOf(admin) : null
  const translations = await trackTranslations('broadcast', [id])
  try {
    await withDraftWrite(
      actor,
      'mailer',
      id,
      db =>
        db.query(
          `UPDATE email_campaigns SET
            title = COALESCE($1, title),
            template_key = COALESCE($2, template_key),
            subject = COALESCE($3, subject),
            template_data = COALESCE($4, template_data),
            audience_type = COALESCE($5, audience_type),
            audience_filter = COALESCE($6, audience_filter),
            scheduled_at = $7,
            channels = COALESCE($9, channels)
           WHERE id = $8`,
          [
            title,
            template_key,
            subject,
            template_data ? JSON.stringify(template_data) : null,
            audience_type,
            audience_filter ? JSON.stringify(audience_filter) : null,
            scheduled_at || null,
            id,
            channels ? JSON.stringify(channels) : null,
          ]
        ),
      { epoch: epochFrom(request) }
    )
  } catch (err) {
    const locked = draftLockResponse(err)
    if (locked) return locked
    throw err
  }
  await translations()

  return NextResponse.json({ success: true })
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'mailer:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  return discardReply(await deleteMailerMessage(actorOf(admin), id))
}
