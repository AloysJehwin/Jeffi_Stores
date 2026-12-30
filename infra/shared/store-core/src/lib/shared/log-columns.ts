// What message_logs / email_logs can hold. A value longer than its varchar column fails the insert, and the
// row is lost: every log write clips to these widths (admin-service/database/tables/logs.sql).

/** message_logs.provider for a send that messaging-service made and charged; its own `messages` row holds the price. */
export const VIA_MESSAGING_SERVICE = 'messaging'

export const MESSAGE_LOG_WIDTHS = { channel: 16, direction: 10, to: 32, from: 32, kind: 64, status: 50, providerSid: 128, entityType: 64, entityId: 128, provider: 16, deliveryStatus: 24, locale: 10 } as const

export const EMAIL_LOG_WIDTHS = { email: 255, from: 255, subject: 255, templateName: 100, status: 50, kind: 64, entityType: 64, entityId: 128, messageId: 255 } as const

export const clip = (v: string | null | undefined, n: number): string | null => (v == null ? null : String(v).slice(0, n))

/** One line in the server log when a log insert fails: the error code and reason, never the row. */
export function warnLogInsert(table: string, err: unknown): void {
  const e = err as { code?: string; message?: string } | null
  console.warn(`[${table}] insert failed: ${e?.code ?? 'error'} ${String(e?.message ?? '').slice(0, 120)}`)
}
