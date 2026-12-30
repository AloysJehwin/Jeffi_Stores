import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { getRedisClient } from '@/lib/shared/redis'
import { storefrontAiAllowed } from '@/lib/shared/storefront-ai'
import { currentBrandNameAsync } from '@/lib/catalog/brand'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { getInboxSettings } from '../inbox-settings'
import { insertInsight } from './insights'
import { aiErrorMessage } from './errors'
import { followUpNudge } from './reply'

// A quotation sent in a WhatsApp chat that nobody answered gets a suggested nudge for staff, once per quotation.
// Hourly per store; a failed model call leaves a failed card (never a canned text).

const BATCH = 20

interface Due {
  quotation_id: string
  quote_number: string
  session_id: string
  customer_lang: string | null
  contact_name: string | null
  first_name: string | null
}

/** Insert follow-up cards for due quotations. Returns how many suggestions were written. */
export async function sweepQuotationFollowUps(): Promise<number> {
  const settings = await getInboxSettings()
  if (settings.followUpHours <= 0) return 0
  const tenant = (await resolveTenantId().catch(() => null)) || 'platform'
  const got = await getRedisClient().set(`wa-ai:followups:${tenant}`, '1', 'EX', 3600, 'NX').catch(() => 'OK')
  if (got !== 'OK') return 0
  if (!(await storefrontAiAllowed().catch(() => false))) return 0

  const due = await queryMany<Due>(
    `SELECT q.id::text AS quotation_id, q.quote_number, s.id::text AS session_id, s.customer_lang, s.contact_name, u.first_name
       FROM quotations q
       JOIN LATERAL (
         SELECT session_id, created_at FROM support_messages
          WHERE entity_type = 'quotation' AND entity_id = q.id AND sender = 'admin'
          ORDER BY created_at DESC LIMIT 1
       ) sent ON true
       JOIN support_sessions s ON s.id = sent.session_id AND s.status = 'open' AND s.channel = 'whatsapp'
       LEFT JOIN users u ON u.id = s.user_id
      WHERE q.status = 'final' AND q.customer_response IS NULL AND q.converted_order_id IS NULL
        AND sent.created_at < now() - ($1::int * interval '1 hour')
        AND NOT EXISTS (SELECT 1 FROM support_messages c WHERE c.session_id = s.id AND c.sender = 'customer' AND c.created_at > sent.created_at)
        AND NOT EXISTS (SELECT 1 FROM support_ai_insights i WHERE i.kind = 'followup' AND i.entity_type = 'quotation' AND i.entity_id = q.id AND i.created_at > sent.created_at)
      ORDER BY sent.created_at LIMIT ${BATCH}`,
    [settings.followUpHours]
  )
  if (!due.length) return 0
  const brand = await currentBrandNameAsync()
  let written = 0
  for (const d of due) {
    const entity = { type: 'quotation', id: d.quotation_id }
    try {
      const reply = await followUpNudge({ brand, lang: d.customer_lang, quoteNumber: d.quote_number, customerName: d.first_name || d.contact_name })
      if (!reply) {
        await insertInsight(d.session_id, 'followup', { entity, lang: d.customer_lang, status: 'failed', error: 'The AI did not write a usable follow-up.' })
        continue
      }
      await insertInsight(d.session_id, 'followup', { entity, lang: d.customer_lang, intent: 'other', reply, status: 'ready' })
      written++
    } catch (err) {
      await insertInsight(d.session_id, 'followup', { entity, lang: d.customer_lang, status: 'failed', error: aiErrorMessage(err) }).catch(() => null)
      // Out of credits or no gateway: the rest would fail the same way.
      break
    }
  }
  return written
}
