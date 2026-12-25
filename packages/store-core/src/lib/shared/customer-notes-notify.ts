import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { adminMailFrom, currentBrandNameAsync, currentAdminBaseUrlAsync } from '@/lib/catalog/brand'
import { ownerAdminEmails, listNotesSince, type CustomerNote } from '@/lib/shared/customer-notes'
import { mailShell } from '@/lib/shared/mail-template'
import { staffByLocale, writeMail, type Mail } from '@/lib/email/recipient'

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const NOTE_DATE: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }

// India's English mail keeps its en-IN date; a store abroad and every other language word it on the store's clock.
export function fmtDate(iso: string, m: Pick<Mail, 'locale' | 'region' | 'f'>): string {
  const abroad = !!m.region && 'isIndia' in m.region && m.region.isIndia === false
  return m.locale === 'en' && !abroad ? new Date(iso).toLocaleString('en-IN', NOTE_DATE) : m.f.date(iso, NOTE_DATE)
}

const EXTRA_CSS = `
  .tag { display: inline-block; background: #eff6ff; color: #1d4ed8; border-radius: 12px; padding: 2px 10px; font-size: 12px; margin: 0 6px 6px 0; }
  .thumb { width: 96px; height: 96px; object-fit: cover; border-radius: 6px; margin: 0 6px 6px 0; border: 1px solid #e0e0e0; }
`

function shell(
  m: Mail,
  brand: string,
  title: string,
  intro: string,
  content: string,
  cta: { href: string; label: string } | null
): string {
  return mailShell({
    ...m.frame,
    brand,
    kicker: m.t('kicker'),
    title,
    content: `
            <p>${esc(intro)}</p>
            ${content}
            ${cta ? `<div class="cta"><a href="${cta.href}" class="button" style="color:#ffffff;">${esc(cta.label)}</a></div>` : ''}
            <p>${m.t('openHint')}</p>`,
    footerLines: [m.t('automated')],
    extraCss: EXTRA_CSS,
  })
}

function noteCard(m: Mail, n: CustomerNote & { customerName?: string }, adminBase: string): string {
  const photos = n.attachments.filter(a => a.kind === 'image')
  const audio = n.attachments.filter(a => a.kind === 'audio')
  const rows: string[] = []
  const row = (key: string, value: string, attr = '') =>
    rows.push(`<div class="info-row"><span class="info-label">${m.t(key)}</span><span${attr}>${value}</span></div>`)
  if (n.customerName)
    row('customer', `<a href="${adminBase}/customers/${n.userId}" style="color:#2563eb;">${esc(n.customerName)}</a>`)
  if (n.orderNumber) row('order', esc(n.orderNumber))
  if (n.adminUsername) row('addedBy', esc(n.adminUsername))
  row('source', m.t(n.source === 'staff_form' ? 'sourceStaffForm' : 'sourceAdminPanel'))
  row('added', fmtDate(n.createdAt, m))
  if (n.sharedWithCustomer) row('visibility', m.t('shared'), ' style="color:#28a745;font-weight:bold;"')
  return `
            <div class="card">
              ${n.title ? `<h3 style="margin-top: 0;">${esc(n.title)}</h3>` : ''}
              ${rows.join('\n')}
              ${n.tags.length ? `<div style="margin-top: 14px;">${n.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
              ${n.body ? `<div class="warning"><strong>${m.t('note')}</strong><p style="margin: 10px 0 0 0; white-space: pre-wrap;">${esc(n.body)}</p></div>` : ''}
              ${photos.length ? `<div style="margin-top: 14px;">${photos.map(p => `<a href="${p.url}"><img class="thumb" src="${p.thumbnailUrl || p.url}" width="96" height="96" alt=""></a>`).join('')}</div>` : ''}
              ${audio.length ? `<p style="margin-top: 10px; font-size: 13px;">${audio.map(a => `<a href="${a.url}" style="color:#2563eb;">${a.durationSeconds ? m.t('voiceMemoTimed', { seconds: a.durationSeconds }) : m.t('voiceMemo')}</a>`).join(' &middot; ')}</p>` : ''}
            </div>`
}

type NoteMail = { subject: string; html: string }

/** One send per owner, written in that owner's language. Best-effort per address. */
async function sendToOwners(
  recipients: { email: string }[],
  write: (m: Mail) => NoteMail,
  meta: { templateName: string; entityType: string | null; entityId: string | null }
): Promise<void> {
  const groups = await staffByLocale(recipients.map(r => r.email).join(','))
  await Promise.all(
    groups.map(async ({ to, lang }) => {
      const m = await writeMail('email.notes', lang)
      const mail = write(m)
      await Promise.all(
        to.split(', ').map(address =>
          sendAuditedMail({ from: adminMailFrom(), to: address, ...mail, kind: 'admin_notification', ...meta, locale: m.locale }).catch(() => {})
        )
      )
    })
  )
}

/** Tell the store owner(s) a staff member captured a note (best-effort, never throws). */
export async function notifyOwnersOfNote(
  note: CustomerNote,
  actor: { email: string; name: string | null }
): Promise<void> {
  try {
    const recipients = await ownerAdminEmails(actor.email)
    if (recipients.length === 0) return
    const brand = await currentBrandNameAsync()
    const adminBase = await currentAdminBaseUrlAsync()
    await sendToOwners(
      recipients,
      m => ({
        subject: note.title ? m.t('newSubjectTitled', { title: note.title, brand }) : m.t('newSubject', { brand }),
        html: shell(
          m,
          brand,
          m.t('newTitle'),
          m.t('newIntro', { name: actor.name || actor.email }),
          noteCard(m, note, adminBase),
          { href: `${adminBase}/customers/${note.userId}`, label: m.t('openCustomer') }
        ),
      }),
      { templateName: 'customer_note_created', entityType: 'customer_note', entityId: note.id }
    )
  } catch {
    /* notification is best-effort */
  }
}

/** Daily digest of notes added in the last `hours` hours, sent to owners. Returns the count. */
export async function sendNotesDigest(hours = 24): Promise<number> {
  const since = new Date(Date.now() - hours * 3600 * 1000).toISOString()
  const notes = await listNotesSince(since)
  if (notes.length === 0) return 0
  const recipients = await ownerAdminEmails(null)
  if (recipients.length === 0) return 0
  const brand = await currentBrandNameAsync()
  const adminBase = await currentAdminBaseUrlAsync()
  const count = notes.length
  await sendToOwners(
    recipients,
    m => ({
      subject: m.t('digestSubject', { count, brand }),
      html: shell(
        m,
        brand,
        m.t('digestTitle'),
        m.t('digestIntro', { count, hours }),
        notes.map(n => noteCard(m, n, adminBase)).join('\n'),
        { href: `${adminBase}/customers`, label: m.t('openCustomers') }
      ),
    }),
    { templateName: 'customer_notes_digest', entityType: null, entityId: null }
  )
  return notes.length
}
