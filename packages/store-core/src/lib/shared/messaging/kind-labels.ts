// Names for what mails and messages are logged under (email_logs.template_name and kind, message_logs.kind). Pages read
// the reader's language from admin.core `audit.logKind`; the English here is the exports' and the fallback.
import { codeLabel, spellOut, type CodeTranslator } from '@/lib/i18n/code-label'

const LABELS: Record<string, string> = {
  edd_update: 'Delivery date update',
  provisioning_alert: 'Setup alert',
  admin_notification: 'Team notification',
  ecom: 'Store platform',
  gmc_alert: 'Google Merchant alert',
  restock: 'Back in stock',
}
const WORDS: Record<string, string> = { otp: 'sign-in code', cert: 'certificate', po: 'purchase order', rfq: 'quotation request' }

/** `admin_otp` reads `Admin sign-in code`, `new_order_admin` `New order (team)`; nothing logged reads `Other`. */
export const messageKindLabel = (kind: string | null | undefined): string => {
  if (!kind) return 'Other'
  const text = spellOut(kind).replace(/ admin$/, ' (team)').split(' ').map(w => WORDS[w.toLowerCase()] ?? w).join(' ')
  return LABELS[kind] ?? text.charAt(0).toUpperCase() + text.slice(1)
}

// i18n-keys: admin.core.audit.logKind.*
export const messageKindText = (t: CodeTranslator, kind: string | null | undefined): string =>
  kind ? codeLabel(t, 'audit.logKind', kind, messageKindLabel(kind)) : t('dashboard.payment.other')
