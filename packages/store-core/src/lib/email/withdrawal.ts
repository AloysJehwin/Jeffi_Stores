import { sendAuditedMail, mailShell, currentBrandNameAsync, escapeHtml } from './shared'
import { mailFor } from './recipient'

// The acknowledgement § 356a (4) BGB asks for, sent at once to the address the declaration gave: what was declared
// and when it arrived, in the store's time zone. It confirms receipt only, not that the withdrawal is valid.

export interface WithdrawalMail {
  id: string
  to: string
  locale: string
  name: string
  order: string
  /** null: the whole order. */
  items: string | null
  /** Date and time received, already in the store's time zone. */
  received: string
  userId: string | null
}

const CELL = 'padding:4px 8px;vertical-align:top'

export async function sendWithdrawalConfirmation(d: WithdrawalMail): Promise<void> {
  const [m, brand] = await Promise.all([mailFor('account', { kind: 'address', email: d.to, override: d.locale }), currentBrandNameAsync()])
  const { t } = m
  const rows: [string, string][] = [
    [t('withdrawal.name'), d.name],
    [t('withdrawal.order'), d.order],
    [t('withdrawal.items'), d.items || t('withdrawal.wholeOrder')],
    [t('withdrawal.email'), d.to],
    [t('withdrawal.mail.received'), d.received],
  ]
  const intro = t('withdrawal.mail.intro', { received: d.received })
  const table = rows
    .map(([k, v]) => `<tr><td style="${CELL};color:#6b7280;white-space:nowrap">${escapeHtml(k)}</td><td style="${CELL}">${escapeHtml(v)}</td></tr>`)
    .join('')
  await sendAuditedMail({
    to: d.to,
    subject: t('withdrawal.mail.subject'),
    html: mailShell({
      brand,
      ...m.frame,
      title: t('withdrawal.mail.title'),
      content: `<p>${escapeHtml(intro)}</p><table role="presentation" style="border-collapse:collapse;margin:12px 0">${table}</table><p>${escapeHtml(t('withdrawal.mail.next'))}</p>`,
    }),
    text: [intro, '', ...rows.map(([k, v]) => `${k}: ${v}`), '', t('withdrawal.mail.next')].join('\n'),
    kind: 'withdrawal',
    templateName: 'withdrawal_confirmation',
    entityType: 'withdrawal',
    entityId: d.id,
    userId: d.userId,
    locale: m.locale,
  })
}
