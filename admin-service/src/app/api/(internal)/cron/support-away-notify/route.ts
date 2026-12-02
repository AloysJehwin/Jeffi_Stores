import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { sweepUnreadAgentReplies } from '@/lib/support/notify'
import { sweepQuotationFollowUps } from '@/lib/support/wa-ai'
import { sweepWaTimers } from '@/lib/whatsapp/timers'
import { sweepBackInStock } from '@/lib/whatsapp/stock-alerts'
import { sweepTokenExpiry } from '@/lib/messaging/meta-token'

export const dynamic = 'force-dynamic'

// Every minute: an agent's reply still unread after 2 minutes, with the customer gone from the chat,
// gets them one email (and a push in the app). Then the WhatsApp inbox's quotation follow-up suggestions (hourly per store)
// and its timers: AI answers that came due and chat reminders.
export async function GET(request: NextRequest) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const notified = await sweepUnreadAgentReplies()
    // Best effort: WhatsApp inbox follow-up suggestions never fail this sweep.
    const followups = await sweepQuotationFollowUps().catch(err => {
      console.error('[support-away-notify] follow-ups failed', err instanceof Error ? err.message : err)
      return 0
    })
    const waTimers = await sweepWaTimers().catch(err => {
      console.error('[support-away-notify] wa timers failed', err instanceof Error ? err.message : err)
      return { replies: 0, reminders: 0 }
    })
    const backInStock = await sweepBackInStock().catch(err => {
      console.error('[support-away-notify] back in stock failed', err instanceof Error ? err.message : err)
      return { claimed: 0, sent: 0, released: 0 }
    })
    const waLink = await sweepTokenExpiry().catch(err => {
      console.error('[support-away-notify] whatsapp link expiry failed', err instanceof Error ? err.message : err)
      return 'none' as const
    })
    return NextResponse.json({ ok: true, notified, followups, waTimers, backInStock, waLink })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Sweep failed' }, { status: 500 })
  }
}
