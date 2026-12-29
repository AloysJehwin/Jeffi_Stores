import nodemailer from 'nodemailer'
import { messagingInline, remoteSend } from '@/lib/shared/messaging/remote'
import { queryOne } from '@/lib/shared/db'
import { findTokenKeys } from '@/lib/templates/variables-shared'
import { messagingGateAllows, debitEmailCost } from '@/lib/shared/messaging/billing'
import { currentReplyScope, recordScopedSend, sesMessageId } from '@/lib/replies/scope'
import { applyMailTheme } from '@/lib/shared/mail-template'
import { storeMailTheme } from '@/lib/catalog/brand'
import { pacedSesSend, sesTierFor } from '@/lib/shared/ses-pace'
import { redactOtpBody } from '@/lib/shared/message-log'
import { EMAIL_LOG_WIDTHS as W, clip, warnLogInsert } from '@/lib/shared/log-columns'
import { sesConnections } from '@jeffi/mail-shell'

// Single chokepoint for outbound mail. Wraps transporter.sendMail and writes
// a row to email_logs (status, body, kind, entity link) so admins can see
// every mail in /admin/audit?tab=mail_log including the rendered HTML body.
//
// Failures still surface — we re-throw after logging so existing try/catch in
// callers continues to work. If the audit insert itself fails, we swallow it
// (one line in the server log) so a logging glitch never blocks the actual mail.

export interface SendAuditedMailOptions {
  to: string | string[]
  subject: string
  html?: string
  text?: string
  amp?: string
  from?: string
  cc?: string | string[]
  bcc?: string | string[]
  replyTo?: string
  /** The footer's "you can reply" line; by default there whenever the mail carries a reply address. */
  replyHint?: boolean
  /** The message this answers (threads the conversation in the customer's mail app). */
  inReplyTo?: string
  attachments?: any[]
  headers?: Record<string, string>
  // Audit metadata — describe what kind of mail this is so the audit log can
  // group/filter and link back to the source entity (order, rfq, invoice...).
  kind: string
  entityType?: string | null
  entityId?: string | null
  userId?: string | null
  templateName?: string | null
  metadata?: Record<string, unknown> | null
  /** The language the mail was written in: recorded on its log row as metadata.locale. */
  locale?: string
  /** To somebody who never asked: from a mailbox of its own, so that a complaint never reaches the account of the order mails. */
  mailbox?: 'outreach'
  // A private mail (a sign-in code, an invite link): email_logs keeps no body and
  // a masked code in the subject, and messaging-service never stores it.
  redactBody?: boolean
}

async function resolveDefaultFrom(): Promise<string> {
  try {
    const { customerMailFromAsync } = await import('@/lib/catalog/brand')
    return await customerMailFromAsync()
  } catch {
    return `noreply@${process.env.PLATFORM_DOMAIN || 'jeffistores.in'}`
  }
}

// nodemailer v10 no longer exposes a `Transporter` namespace type; createTransport returns a Mail
// instance, so derive the type from the function's return.
type MailTransport = ReturnType<typeof nodemailer.createTransport>
let transporter: MailTransport | null = null
function getTransporter(): MailTransport {
  if (!transporter) {
    // Pooled: a broadcast reuses a few SMTP connections instead of opening one per mail.
    transporter = nodemailer.createTransport({
      pool: true,
      maxConnections: sesConnections(),
      host: 'email-smtp.us-east-1.amazonaws.com',
      port: 465,
      secure: true,
      auth: {
        user: process.env.SES_SMTP_USER,
        pass: process.env.SES_SMTP_PASSWORD,
      },
    })
  }
  return transporter
}

let outreachTransporter: MailTransport | null = null
function getOutreachTransporter(): MailTransport {
  const url = process.env.OUTREACH_SMTP_URL?.trim()
  if (!url) throw new Error('OUTREACH_SMTP_URL is not set')
  return (outreachTransporter ??= nodemailer.createTransport({ url, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000 }))
}

function joinAddrs(v: string | string[] | undefined): string | null {
  if (!v) return null
  return Array.isArray(v) ? v.join(', ') : v
}

async function logMail(opts: {
  to: string
  from: string
  cc: string | null
  bcc: string | null
  subject: string
  html: string | null
  text: string | null
  kind: string
  entityType: string | null
  entityId: string | null
  userId: string | null
  templateName: string | null
  metadata: Record<string, unknown> | null
  status: 'sent' | 'failed' | 'skipped'
  error: string | null
  messageId: string | null
}) {
  try {
    await queryOne(
      `INSERT INTO email_logs (
         user_id, email, from_email, cc, bcc, subject, body_html, body_text,
         template_name, status, kind, entity_type, entity_id, error, message_id, metadata
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [
        opts.userId,
        clip(opts.to, W.email),
        clip(opts.from, W.from),
        opts.cc,
        opts.bcc,
        clip(opts.subject, W.subject),
        opts.html,
        opts.text,
        clip(opts.templateName, W.templateName),
        clip(opts.status, W.status),
        clip(opts.kind, W.kind),
        clip(opts.entityType, W.entityType),
        clip(opts.entityId, W.entityId),
        opts.error,
        clip(opts.messageId, W.messageId),
        opts.metadata ? JSON.stringify(opts.metadata) : null,
      ]
    )
  } catch (err) {
    // Audit must never block real mail flow.
    warnLogInsert('email_logs', err)
  }
}

// Never mail a raw registered variable token: any {store_name} / {{customer_first_name}} / custom
// variable a path forgot to fill is substituted here and logged.
async function guardTokens(o: SendAuditedMailOptions): Promise<SendAuditedMailOptions> {
  if (![o.subject, o.html, o.amp, o.text].some(p => p && findTokenKeys(p).length > 0)) return o
  try {
    const { guardTemplateTokens } = await import('@/lib/templates/variables')
    const to = Array.isArray(o.to) ? o.to[0] : o.to
    return await guardTemplateTokens(o, { to, userId: o.userId, templateName: o.templateName })
  } catch {
    return o
  }
}

// A theming failure must never stop the mail: send it in the default look instead.
async function themed(html: string, replyHint: boolean): Promise<string> {
  try {
    return applyMailTheme(html, { ...(await storeMailTheme()), replyHint })
  } catch {
    return html
  }
}

export async function sendAuditedMail(input: SendAuditedMailOptions): Promise<{ messageId?: string }> {
  const tagged = input.locale ? { ...input, metadata: { ...input.metadata, locale: input.locale } } : input
  const guarded = await guardTokens(tagged)
  // Inside withReplyContext(): the customer's reply comes back to this question.
  const scope = currentReplyScope()
  const scoped = scope && !guarded.replyTo ? { ...guarded, replyTo: scope.replyTo, entityType: guarded.entityType ?? scope.entityType, entityId: guarded.entityId ?? scope.entityId } : guarded
  // The store's accent colour, and a reply line when replies come back to us.
  const o = scoped.html ? { ...scoped, html: await themed(scoped.html, scoped.replyHint ?? !!scoped.replyTo) } : scoped
  // No explicit from → use the CURRENT store's customer sender (tenant on a tenant host, platform
  // off-tenant) instead of a hardcoded "Jeffi Store's", which leaked into tenant-facing mail.
  const from = o.from || (await resolveDefaultFrom())
  const to = Array.isArray(o.to) ? o.to.join(', ') : o.to
  const cc = joinAddrs(o.cc)
  const bcc = joinAddrs(o.bcc)
  // What the log keeps of the mail; the mail itself goes out unchanged.
  const kept = o.redactBody
    ? { subject: redactOtpBody(o.subject) ?? '', html: null, text: null }
    : { subject: o.subject, html: o.html ?? null, text: o.text ?? null }

  // Local kill-switch: when MAIL_DISABLED=true (dev), do NOT hit SES — but still
  // write the audit row so you can see what would have been sent in /admin/audit.
  if (process.env.MAIL_DISABLED === 'true') {
    await logMail({
      to,
      from,
      cc,
      bcc,
      ...kept,
      kind: o.kind,
      entityType: o.entityType ?? null,
      entityId: o.entityId ?? null,
      userId: o.userId ?? null,
      templateName: o.templateName ?? null,
      metadata: { ...(o.metadata ?? {}), mailDisabled: true },
      status: 'skipped',
      error: null,
      messageId: null,
    })
    return {}
  }

  try {
    if (!(await messagingGateAllows('email', false))) {
      await logMail({
        to,
        from,
        cc,
        bcc,
        ...kept,
        kind: o.kind,
        entityType: o.entityType ?? null,
        entityId: o.entityId ?? null,
        userId: o.userId ?? null,
        templateName: o.templateName ?? null,
        metadata: { ...(o.metadata ?? {}), walletBlocked: true },
        status: 'skipped',
        error: 'wallet balance too low',
        messageId: null,
      })
      return {}
    }
    if (!messagingInline() && !o.headers && !o.mailbox && !o.redactBody && !o.cc && !o.bcc && !o.amp && !o.attachments?.length && typeof o.to === 'string') {
      // The HTML is final here: messaging-service must not wrap it in its own layout again.
      const r = await remoteSend({ channel: 'email', to: o.to, from, subject: o.subject, body: o.html ?? o.text ?? '', layout: 'none', reply_to: o.replyTo, in_reply_to: o.inReplyTo, metadata: { kind: o.kind, ...(o.locale && { locale: o.locale }) } })
      await logMail({ to, from, cc, bcc, ...kept, kind: o.kind, entityType: o.entityType ?? null, entityId: o.entityId ?? null, userId: o.userId ?? null, templateName: o.templateName ?? null, metadata: { ...(o.metadata ?? {}), via: 'messaging-service' }, status: r.ok ? 'sent' : 'failed', error: r.error ?? null, messageId: r.providerRef ?? null })
      if (!r.ok) throw new Error(r.error ?? 'messaging-service send failed')
      await recordScopedSend({ channel: 'email', emailMessageIds: [r.providerRef && (r.providerRef.includes('@') ? r.providerRef : `${r.providerRef}@email.amazonses.com`)] })
      return { messageId: r.providerRef }
    }
    const message = {
      from,
      to: o.to,
      subject: o.subject,
      html: o.html,
      text: o.text,
      amp: o.amp,
      cc: o.cc,
      bcc: o.bcc,
      replyTo: o.replyTo,
      inReplyTo: o.inReplyTo,
      references: o.inReplyTo,
      attachments: o.attachments,
      headers: o.headers,
    }
    const info = o.mailbox ? await getOutreachTransporter().sendMail(message) : await pacedSesSend(() => getTransporter().sendMail(message), sesTierFor(o.kind))
    await logMail({
      to,
      from,
      cc,
      bcc,
      ...kept,
      kind: o.kind,
      entityType: o.entityType ?? null,
      entityId: o.entityId ?? null,
      userId: o.userId ?? null,
      templateName: o.templateName ?? null,
      metadata: o.metadata ?? null,
      status: 'sent',
      error: null,
      messageId: info.messageId ?? null,
    })
    if (!o.mailbox) await debitEmailCost(info.messageId)
    await recordScopedSend({ channel: 'email', emailMessageIds: [info.messageId, sesMessageId(info.response)] })
    return { messageId: info.messageId }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    await logMail({
      to,
      from,
      cc,
      bcc,
      ...kept,
      kind: o.kind,
      entityType: o.entityType ?? null,
      entityId: o.entityId ?? null,
      userId: o.userId ?? null,
      templateName: o.templateName ?? null,
      metadata: o.metadata ?? null,
      status: 'failed',
      error: message.slice(0, 2000),
      messageId: null,
    })
    throw err
  }
}
