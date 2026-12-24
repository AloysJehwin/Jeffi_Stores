import { sendAuditedMail, mailShell, currentBrandNameAsync, currentAdminBaseUrlAsync, getAdminNotificationEmails, escapeHtml } from './shared'
import { mailFor, sendStaffMail } from './recipient'

// The acknowledgement § 356a (4) BGB asks for, sent at once to the address the declaration gave: what was declared
// and when it arrived, in the store's time zone. It confirms receipt only, not that the withdrawal is valid.
// The store's admins get the same facts, since the 14 days for the refund run from the declaration.
// The form takes any address, so what the shopper typed goes out with anything a mail app would link broken up: the
// store's address must not carry a stranger's links. The database keeps it as typed.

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

/** 'https://' → 'https: //' and 'shop.example' → 'shop .example', so no mail app links them. '2.5 kg' and 'Nr. 1042'
 *  stay as they are. */
export function unlinked(text: string): string {
  return text.replace(/:\/\//g, ': //').replace(/\.(?=\p{L}{2})/gu, ' .')
}

export async function sendWithdrawalConfirmation(d: WithdrawalMail): Promise<void> {
  const [m, brand] = await Promise.all([mailFor('account', { kind: 'address', email: d.to, override: d.locale }), currentBrandNameAsync()])
  const { t } = m
  const rows: [string, string][] = [
    [t('withdrawal.name'), unlinked(d.name)],
    [t('withdrawal.order'), unlinked(d.order)],
    [t('withdrawal.items'), d.items ? unlinked(d.items) : t('withdrawal.wholeOrder')],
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

export interface WithdrawalStaffMail {
  id: string
  name: string
  email: string
  order: string
  /** null: the whole order. */
  items: string | null
  /** Date and time received in the store's time zone, in a reader's language. */
  received: (locale: string) => string
  /** The order the number and email matched, if any. */
  match: { id: string; number: string } | null
}

/** The facts the withdrawal task holds, to every admin in their own language, with a link to the order if one matched. */
export async function sendWithdrawalStaffMail(d: WithdrawalStaffMail): Promise<void> {
  const [list, brand, adminBase] = await Promise.all([getAdminNotificationEmails(), currentBrandNameAsync(), currentAdminBaseUrlAsync()])
  const link = d.match ? `${adminBase}/orders/${encodeURIComponent(d.match.id)}` : null
  await sendStaffMail(list, 'account', async (to, m) => {
    const { t } = m
    const received = d.received(m.locale)
    const rows: [string, string][] = [
      [t('withdrawal.staff.name'), unlinked(d.name)],
      [t('withdrawal.staff.email'), d.email],
      [t('withdrawal.order'), unlinked(d.order)],
      [t('withdrawal.items'), d.items ? unlinked(d.items) : t('withdrawal.wholeOrder')],
      [t('withdrawal.mail.received'), received],
    ]
    const intro = t('withdrawal.staff.intro', { received })
    const notes = [...(d.match ? [] : [t('withdrawal.staff.noMatch')]), t('withdrawal.staff.next')]
    const table = rows
      .map(([k, v]) => `<tr><td style="${CELL};color:#6b7280;white-space:nowrap">${escapeHtml(k)}</td><td style="${CELL}">${escapeHtml(v)}</td></tr>`)
      .join('')
    const button = link ? `<div class="cta"><a href="${link}" class="button">${escapeHtml(t('withdrawal.staff.open'))}</a></div>` : ''
    return sendAuditedMail({
      to,
      subject: d.match ? t('withdrawal.staff.subject', { number: d.match.number }) : t('withdrawal.staff.subjectNoMatch'),
      html: mailShell({
        brand,
        ...m.frame,
        title: t('withdrawal.staff.title'),
        content: `<p>${escapeHtml(intro)}</p><table role="presentation" style="border-collapse:collapse;margin:12px 0">${table}</table>${notes.map(n => `<p>${escapeHtml(n)}</p>`).join('')}${button}`,
      }),
      text: [intro, '', ...rows.map(([k, v]) => `${k}: ${v}`), '', ...notes, ...(link ? ['', `${t('withdrawal.staff.open')}: ${link}`] : [])].join('\n'),
      kind: 'withdrawal',
      templateName: 'withdrawal_staff',
      entityType: 'withdrawal',
      entityId: d.id,
      locale: m.locale,
    })
  })
}
