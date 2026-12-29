import { pool } from './suppression'

// What became of a campaign's WhatsApp and SMS, from messaging-service's events in the same database: delivered, read
// (kept as opened, so "didn't open it" holds for WhatsApp too), or not delivered after all.

/** Copies what is new onto the messages of the last week. Returns how many rows changed. */
export async function syncDelivery(): Promise<number> {
  const r = await pool().query(
    `UPDATE ecom_campaign_recipients r
        SET delivered_at = COALESCE(r.delivered_at, e.delivered), opened_at = COALESCE(r.opened_at, e.read),
            status = CASE WHEN e.lost THEN 'failed' ELSE r.status END, reason = CASE WHEN e.lost THEN left(COALESCE(e.error, 'Not delivered'), 300) ELSE r.reason END
       FROM (SELECT m.provider_ref, m.error, m.status = 'failed' AS lost,
                    min(v.occurred_at) FILTER (WHERE v.event IN ('delivered', 'read')) AS delivered, min(v.occurred_at) FILTER (WHERE v.event = 'read') AS read
               FROM ecom_campaign_recipients w JOIN messages m ON m.provider_ref = w.provider_ref LEFT JOIN message_events v ON v.message_id = m.id
              WHERE w.channel <> 'email' AND w.status = 'sent' AND w.sent_at > now() - interval '7 days'
                AND (w.delivered_at IS NULL OR (w.channel = 'whatsapp' AND w.opened_at IS NULL))
              GROUP BY m.id) e
      WHERE r.provider_ref = e.provider_ref AND r.channel <> 'email' AND r.status = 'sent'
        AND (e.lost OR (r.delivered_at IS NULL AND e.delivered IS NOT NULL) OR (r.opened_at IS NULL AND e.read IS NOT NULL))`
  )
  return r.rowCount ?? 0
}
