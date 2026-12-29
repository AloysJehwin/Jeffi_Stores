import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { normalizePhone } from '@controller/lib/ecom-campaigns/contacts'
import { addSuppression } from '@controller/lib/ecom-campaigns/suppression'

// An owner's yes to news and tips from us on WhatsApp (owners.whatsapp_opt_in_*). It holds for one number.

/** The number they said yes for, or null. */
export async function whatsAppNews(ownerId: string): Promise<string | null> {
  const r = await controlPlanePool().query(`SELECT whatsapp_opt_in_phone FROM owners WHERE id = $1 AND whatsapp_opt_in_at IS NOT NULL`, [ownerId])
  return r.rows[0]?.whatsapp_opt_in_phone ?? null
}

/** Records the yes; null when it isn't a phone number. An earlier STOP is lifted only for a number they have proven is theirs. */
export async function allowWhatsAppNews(ownerId: string, rawPhone: unknown): Promise<string | null> {
  const { value, valid } = normalizePhone(rawPhone)
  if (!valid || !value) return null
  await controlPlanePool().query(
    `UPDATE owners SET whatsapp_opt_in_at = now(), whatsapp_opt_in_phone = $2::varchar
      WHERE id = $1 AND (whatsapp_opt_in_at IS NULL OR whatsapp_opt_in_phone IS DISTINCT FROM $2::varchar)`,
    [ownerId, value]
  )
  await controlPlanePool().query(
    `DELETE FROM ecom_marketing_suppressions s USING owners o
      WHERE o.id = $1 AND o.phone = $2::varchar AND o.phone_verified_at IS NOT NULL
        AND s.channel = 'phone' AND s.value = $2::varchar AND s.source = 'whatsapp'`,
    [ownerId, value]
  )
  return value
}

export async function endWhatsAppNews(ownerId: string): Promise<void> {
  await controlPlanePool().query(`UPDATE owners SET whatsapp_opt_in_at = NULL, whatsapp_opt_in_phone = NULL WHERE id = $1`, [ownerId])
}

/** Their number changed: the yes moves with it, so whoever gets the old number hears nothing from us. */
export async function moveWhatsAppNews(ownerId: string, from: string | null | undefined, to: string): Promise<void> {
  if (!from || from === to) return
  await controlPlanePool().query(`UPDATE owners SET whatsapp_opt_in_phone = $3 WHERE id = $1 AND whatsapp_opt_in_phone = $2`, [ownerId, from, to])
}

/** STOP written to our number: on the unsubscribe list, and no yes left for it. */
export async function stopWhatsAppNews(phone: string): Promise<void> {
  const s = await addSuppression(phone, 'unsubscribed', 'whatsapp')
  if (s) await controlPlanePool().query(`UPDATE owners SET whatsapp_opt_in_at = NULL, whatsapp_opt_in_phone = NULL WHERE whatsapp_opt_in_phone = $1`, [s.value])
}
