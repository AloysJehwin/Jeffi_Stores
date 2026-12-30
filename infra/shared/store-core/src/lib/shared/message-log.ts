import { query } from '@/lib/shared/db'
import { MESSAGE_LOG_WIDTHS as WIDTHS, clip, warnLogInsert } from '@/lib/shared/log-columns'

// Persist an SMS/WhatsApp message to message_logs (outbound sends + inbound replies).
// OTP messages ARE logged, but the sensitive value (the code itself) is redacted —
// we keep the message shape/context, never the secret. Fire-and-forget: never
// throws, never blocks the send path; a failed insert leaves one line in the server log.

// Mask the actual secret in OTP/verification messages while keeping the wording.
// We only mask the CODE itself — a 4–8 char token that is (nearly) all digits —
// never the surrounding English words. Two passes:
//   1) a code that directly follows an OTP/code/pin keyword + separator
//   2) any remaining standalone 4–8 digit run (defensive)
export function redactOtpBody(body: string | null): string | null {
  if (!body) return body
  const MASK = '••••••'
  const isCodeLike = (s: string) => /^[0-9][0-9A-Za-z]{2,7}$/.test(s) && /\d/.test(s)
  return body
    .replace(
      /\b(otp|code|password|pin)\b(\s*(?:is|:|=)?\s*)([A-Za-z0-9]{3,12})/gi,
      (m, kw: string, sep: string, val: string) => (isCodeLike(val) ? `${kw}${sep}${MASK}` : m)
    )
    .replace(/\b\d{4,8}\b/g, MASK)
}

export function logMessage(params: {
  channel: 'sms' | 'whatsapp'
  to: string
  from: string
  body: string | null
  kind: string
  status: 'sent' | 'failed' | 'received'
  direction?: 'outbound' | 'inbound'
  error?: string | null
  providerSid?: string | null
  userId?: string | null
  entityType?: string | null
  entityId?: string | null
  provider?: string | null
  price?: number | null
  deliveryStatus?: string | null
  /** The language the message went out in; null when typed by a person or not known. */
  locale?: string | null
}): void {
  // OTP messages are logged for the audit trail, but with the code redacted so
  // the secret never lands in the DB.
  const body = params.kind === 'otp' ? redactOtpBody(params.body) : params.body
  query(
    `INSERT INTO message_logs (channel, direction, to_number, from_number, body, kind, status, error, provider_sid, user_id, entity_type, entity_id, provider, price, delivery_status, locale)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [
      clip(params.channel, WIDTHS.channel),
      clip(params.direction ?? 'outbound', WIDTHS.direction),
      clip(params.to, WIDTHS.to),
      clip(params.from, WIDTHS.from),
      body,
      clip(params.kind, WIDTHS.kind),
      clip(params.status, WIDTHS.status),
      params.error ?? null,
      clip(params.providerSid, WIDTHS.providerSid),
      params.userId ?? null,
      clip(params.entityType, WIDTHS.entityType),
      clip(params.entityId, WIDTHS.entityId),
      clip(params.provider, WIDTHS.provider),
      params.price ?? null,
      clip(params.deliveryStatus, WIDTHS.deliveryStatus),
      clip(params.locale, WIDTHS.locale),
    ]
  ).catch(err => warnLogInsert('message_logs', err))
}
