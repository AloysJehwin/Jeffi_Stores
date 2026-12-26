import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, query } from '@/lib/shared/db'
import { actorOf, draftLockResponse, epochFrom, lockNewDraft, withDraftPublish } from '@/lib/admin/draft-locks'
import { adminApi } from '@/lib/i18n/api-text'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { hasOffset, scheduledAtIn } from '../../schedule-time'
import { messageHasContent } from '@/lib/messaging/content-check'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const admin = await authenticateAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!hasScope(admin.role, admin.scopes, 'mailer:write'))
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })

  const campaign = await queryOne<{ status: string; scheduled_at: string | null; template_key: string; channels: object | null }>(
    'SELECT status, scheduled_at, template_key, channels FROM email_campaigns WHERE id = $1',
    [id]
  )
  if (!campaign) return NextResponse.json({ error: await adminApi('notFound') }, { status: 404 })
  if (campaign.status === 'sent' || campaign.status === 'sending') {
    return NextResponse.json({ error: 'Campaign already sent or is currently sending' }, { status: 400 })
  }
  if (!messageHasContent(campaign)) return NextResponse.json({ error: await adminApi('messageNoChannel') }, { status: 400 })

  const body = await request.json().catch(() => ({}))
  const dispatchNow = body.dispatchNow === true
  // DateTimePicker returns the store's wall clock: add its zone's offset so Postgres stores the right moment
  const rawScheduled = body.scheduled_at as string | undefined
  const scheduledAt = rawScheduled
    ? hasOffset(rawScheduled)
      ? rawScheduled
      : scheduledAtIn(rawScheduled, await getStoreRegion().catch(() => INDIA_REGION))
    : undefined

  // "Schedule" with a time that is over sends nothing.
  const planned = dispatchNow ? null : (scheduledAt ?? campaign.scheduled_at)
  if (planned && new Date(planned) <= new Date()) return NextResponse.json({ error: await adminApi('scheduleTimeOver') }, { status: 400 })

  // Only the draft's lock holder sends it; leaving 'draft' (scheduled or sending) closes the lock as sent.
  const actor = campaign.status === 'draft' ? actorOf(admin) : null
  const send = (sql: string, params: unknown[]) =>
    withDraftPublish(actor, 'mailer', id, db => db.query(sql, params), { epoch: epochFrom(request), reason: 'sent' })

  try {
    // If a scheduled_at was passed in the body, persist it and mark scheduled
    if (!dispatchNow && scheduledAt) {
      await send(`UPDATE email_campaigns SET status = 'scheduled', scheduled_at = $1 WHERE id = $2`, [scheduledAt, id])
      return NextResponse.json({ scheduled: true, scheduled_at: scheduledAt })
    }

    // If already scheduled (from DB) and not dispatchNow, just confirm
    if (planned) {
      await send(`UPDATE email_campaigns SET status = 'scheduled' WHERE id = $1`, [id])
      return NextResponse.json({ scheduled: true, scheduled_at: campaign.scheduled_at })
    }

    // Mark as queued immediately — return fast to the client
    await send(`UPDATE email_campaigns SET status = 'sending' WHERE id = $1`, [id])
  } catch (err) {
    const locked = draftLockResponse(err)
    if (locked) return locked
    throw err
  }

  // Fire-and-forget background send (does NOT block the response). On failure the campaign is a
  // draft again and goes back to the admin who sent it.
  sendInBackground(id).catch(err => {
    console.error(`[mailer] send ${id} failed:`, err)
    query(`UPDATE email_campaigns SET status = 'draft' WHERE id = $1`, [id])
      .then(() => lockNewDraft(actor, 'mailer', id))
      .catch(() => {})
  })

  return NextResponse.json({ queued: true })
}

// Background send — runs after the HTTP response is already returned; email is paced to the SES rate.
async function sendInBackground(campaignId: string) {
  const { sendCampaign } = await import('@/lib/shared/email-campaigns')
  await sendCampaign(campaignId)
}
