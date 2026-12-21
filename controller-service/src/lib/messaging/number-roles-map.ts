import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { PLATFORM_TENANT_ID } from '@/lib/messaging/audiences'
import { listTenantSenders, type TenantSenderMeta } from '@/lib/messaging/tenant-senders'
import { platformDefaultSenders } from '@/lib/shared/messaging'
import { mergeVoiceSettings } from '@/lib/providers/voice-settings'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { numberRolesMap, type NumberMap, type NumberMapInput } from '@/lib/messaging/number-roles'

// Providers → Numbers: every number the platform uses and where (lib/messaging/number-roles.ts), from the flagship's
// sender rows, the platform env defaults, the AI caller's ID and the flagship site's printed phone and chat link.

async function callerId(): Promise<NumberMapInput['caller']> {
  const r = await controlPlanePool().query<{ key: string; value: unknown }>(
    `SELECT key, value FROM platform_provider_settings WHERE tenant_id IS NULL AND key IN ('voice_provider', 'voice_config')`
  ).catch(() => ({ rows: [] as { key: string; value: unknown }[] }))
  const m = new Map(r.rows.map(x => [x.key, x.value]))
  const s = mergeVoiceSettings(m.get('voice_config'))
  // The chosen calling provider dials; the other one's number is idle.
  const exotel = m.get('voice_provider') !== 'twilio_test'
  const number = exotel ? s.exotel.callerId : s.twilioTest.from
  return number ? { number, provider: exotel ? 'exotel' : 'twilio' } : null
}

async function shownNumbers(): Promise<NonNullable<NumberMapInput['shown']>> {
  const id = await getSiteControls().then(c => c.identity).catch(() => null)
  if (!id) return []
  return [
    ...(id.phone ? [{ place: 'site_phone' as const, number: id.phone }] : []),
    ...(id.whatsapp ? [{ place: 'site_whatsapp' as const, number: `+${id.whatsapp.replace(/\D/g, '')}` }] : []),
  ]
}

export async function platformNumberMap(): Promise<{ map: NumberMap; senders: TenantSenderMeta[] }> {
  // Uncached read: Get a number's router.refresh() shows the bought number at once.
  const [senders, platform, caller, shown] = await Promise.all([
    listTenantSenders(PLATFORM_TENANT_ID),
    platformDefaultSenders().catch(() => null),
    callerId(),
    shownNumbers(),
  ])
  const map = numberRolesMap({
    rows: senders.map(s => ({ audience: s.audience, channel: s.channel, sender: s.sender, status: s.status, provider: s.provider })),
    platform,
    caller,
    shown,
  })
  return { map, senders }
}
