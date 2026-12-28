import { COUNTRIES } from '@jeffi/i18n'
import { parseUserAgent } from '@/lib/traffic/user-agent'
import { controlPlanePool } from '@/lib/tenant-registry'

// The workflow KPI "previews opened": an outreach event when someone opens the preview link a lead was sent, for the
// contact whose site it is, at most once a day by the outreach program's clock (India's). A program fetching the link
// is no one opening it: WhatsApp fetches it itself for the message's preview card.

const FETCHER = /whatsapp|skypeuripreview|iframely|embedly/i
const OUTREACH_ZONE = COUNTRIES.IN.timeZones[0]

export const isFetcher = (ua: string | null | undefined): boolean => !ua || parseUserAgent(ua).device === 'Bot' || FETCHER.test(ua)

export async function recordPreviewOpened(siteId: string, ua: string | null | undefined): Promise<void> {
  if (isFetcher(ua)) return
  await controlPlanePool().query(
    `INSERT INTO outreach_events (contact_id, kind, data, actor)
     SELECT c.id, 'preview_opened', jsonb_build_object('siteId', c.showcase_site_id), 'showcase'
       FROM outreach_contacts c
      WHERE c.showcase_site_id = $1
        AND NOT EXISTS (SELECT 1 FROM outreach_events e WHERE e.contact_id = c.id AND e.kind = 'preview_opened'
                          AND e.created_at >= date_trunc('day', now() AT TIME ZONE $2) AT TIME ZONE $2)`,
    [siteId, OUTREACH_ZONE]
  )
}
