import 'server-only'
import {
  sendAuditedMail,
  mailShell,
  createAdminNotification,
  getAdminNotificationEmails,
  customerMailFromAsync,
  adminMailFrom,
  currentBrandNameAsync,
  currentAdminBaseUrlAsync,
  platformAdminEmail,
  storeContactLine,
  storeAddressLine,
  storeBaseUrlAsync,
  escapeHtml,
} from './shared'
import { bareEmailDoc } from '@/lib/templates/email-layouts'
import { mailFor, sendStaffMail, type Mail } from './recipient'

export async function sendNewReviewNotification(review: any, user: any, product: any) {
  const adminEmail = await getAdminNotificationEmails()
  const brand = await currentBrandNameAsync()
  const reviewsUrl = `${await currentAdminBaseUrlAsync()}/reviews`
  const from = adminMailFrom()

  try {
    const info = await sendStaffMail(adminEmail, 'email', async (to, m) => {
      const { t, f } = m
      const infoRow = (label: string, value: string) => `
          <div class="info-row">
            <span class="info-label">${label}</span>
            ${value}
          </div>
`
      const html = mailShell({
        brand,
        ...m.frame,
        kicker: t('review.kicker'),
        title: t('review.title'),
        extraCss: `
        .stars { color: #ffc107; font-size: 20px; margin: 10px 0; }
      `,
        content: `
        <div class="card">
          <h3 style="margin-top: 0;">${t('review.details')}</h3>
          ${infoRow(t('review.product'), `<span>${product.name}</span>`)}
          ${infoRow(t('review.customer'), `<span>${user.first_name} ${user.last_name}</span>`)}
          ${infoRow(t('core.email'), `<span>${user.email}</span>`)}
          ${infoRow(t('review.rating'), `<span class="stars">${review.rating}/5</span>`)}
          ${review.is_verified_purchase ? infoRow(t('core.status'), `<span style="color: #28a745; font-weight: bold;">${t('review.verified')}</span>`) : ''}
          ${infoRow(t('review.submitted'), `<span>${f.date(review.created_at, { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>`)}
          ${
            review.title
              ? `
          <div style="margin-top: 20px;">
            <strong>${t('review.reviewTitle')}</strong>
            <p style="margin: 5px 0; font-size: 16px;">${review.title}</p>
          </div>
          `
              : ''
          }

          <div class="warning">
            <strong>${t('review.comment')}</strong>
            <p style="margin: 10px 0 0 0; white-space: pre-wrap;">${review.comment}</p>
          </div>
        </div>

        <div class="cta">
          <a href="${reviewsUrl}" class="button" style="color:#ffffff;">
            ${t('review.moderate')}
          </a>
        </div>
      `,
        footerLines: [t('review.footer', { brand }), t('review.footerHint')],
      })
      return sendAuditedMail({
        from,
        to,
        subject: t('review.subject', { product: product.name }),
        html,
        kind: 'admin_notification',
        templateName: 'new_review',
        entityType: 'product_reviews',
        entityId: review?.id ?? null,
        userId: user?.id ?? null,
        locale: m.locale,
      })
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendPaymentFailedAdminNotification(
  order: {
    order_number: string
    id: string
    customer_name: string
    customer_email: string
    total_amount: string | number
    customer_phone?: string
  },
  errorDescription?: string
) {
  const adminEmail = await getAdminNotificationEmails()

  createAdminNotification({
    type: 'payment_failed',
    category: 'orders',
    title: `Payment failed — ${order.order_number}`,
    message: errorDescription || `Payment failed for ${order.customer_name}`,
    link: `/admin/orders/${order.id}`,
    entityType: 'order',
    entityId: String(order.id),
    severity: 'warning',
    scope: 'orders:read',
  }).catch(() => {})

  const brand = await currentBrandNameAsync()
  const orderUrl = `${await currentAdminBaseUrlAsync()}/orders/${order.id}`
  const from = adminMailFrom()

  try {
    const info = await sendStaffMail(adminEmail, 'email', async (to, m) => {
      const { t, f } = m
      const html = mailShell({
        brand,
        ...m.frame,
        kicker: t('core.adminNotification'),
        title: t('paymentFailed.title'),
        content: `
        <div class="danger">
          <p style="font-size: 18px; margin: 0;"><strong>${t('newOrder.orderHash', { number: order.order_number })}</strong></p>
        </div>

        <div class="card">
          <h3>${t('newOrder.customerInfo')}</h3>
          <p><strong>${t('core.name')}</strong> ${order.customer_name}</p>
          <p><strong>${t('core.email')}</strong> ${order.customer_email}</p>
          ${order.customer_phone ? `<p><strong>${t('core.phone')}</strong> ${order.customer_phone}</p>` : ''}
        </div>

        <div class="card">
          <h3>${t('paymentFailed.details')}</h3>
          <p><strong>${t('paymentFailed.orderAmount')}</strong> ${f.money(parseFloat(String(order.total_amount)))}</p>
          <p><strong>${t('core.status')}</strong> <span style="color: #ef4444; font-weight: bold;">${t('paymentFailed.badge')}</span></p>
          ${errorDescription ? `<p><strong>${t('paymentFailed.reason')}</strong> ${errorDescription}</p>` : ''}
          <p><strong>${t('paymentFailed.time')}</strong> ${f.date(new Date(), { dateStyle: 'long', timeStyle: 'short' })}</p>
        </div>

        <div class="warning">
          <h4 style="margin-top: 0;">${t('paymentFailed.autoCancel')}</h4>
          <p>${t.markup('paymentFailed.window', { strong: chunks => `<strong>${chunks}</strong>` })}</p>
        </div>

        <div class="cta">
          <a href="${orderUrl}" class="button">
            ${t('newOrder.viewInAdmin')}
          </a>
        </div>
      `,
      })
      return sendAuditedMail({
        from,
        to,
        subject: t('paymentFailed.subject', { number: order.order_number }),
        html,
        kind: 'admin_notification',
        templateName: 'payment_failed_admin',
        entityType: 'orders',
        entityId: order?.id ?? null,
        locale: m.locale,
      })
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

/** A chargeback needs evidence on the Razorpay dashboard before its deadline. */
export async function sendDisputeAdminEmail(d: {
  disputeId: string
  paymentId: string
  amount: number
  orderId: string | null
  orderNumber: string | null
  respondBy: Date | null
}) {
  const [list, brand, adminBase] = await Promise.all([getAdminNotificationEmails(), currentBrandNameAsync(), currentAdminBaseUrlAsync()])
  const from = adminMailFrom()
  return sendStaffMail(list, 'email', async (to, m) => {
    const { t, f } = m
    const amount = f.money(d.amount)
    const due = d.respondBy ? f.date(d.respondBy, { dateStyle: 'long', timeStyle: 'short' }) : null
    const orderText = d.orderNumber ? t('dispute.order', { number: d.orderNumber }) : null
    const label = d.orderNumber ? t('dispute.order', { number: escapeHtml(d.orderNumber) }) : t('dispute.paymentRef', { id: escapeHtml(d.paymentId) })
    const what = orderText ?? d.paymentId
    return sendAuditedMail({
      from,
      to,
      subject: due ? t('dispute.subjectDue', { what, due }) : t('dispute.subject', { what }),
      html: mailShell({
        brand,
        ...m.frame,
        kicker: t('core.actionRequired'),
        title: t('dispute.title'),
        content: `
        <div class="danger">
          <p style="font-size: 18px; margin: 0;">${t.markup('dispute.disputed', { label, amount, strong: chunks => `<strong>${chunks}</strong>` })}</p>
        </div>
        <div class="card">
          <p><strong>${t('dispute.dispute')}</strong> ${escapeHtml(d.disputeId)}</p>
          <p><strong>${t('dispute.payment')}</strong> ${escapeHtml(d.paymentId)}</p>
          ${due ? `<p><strong>${t('dispute.respondBy')}</strong> ${due}</p>` : ''}
        </div>
        <div class="warning">
          <p style="margin: 0;">${t('dispute.proof')}</p>
        </div>
        <div class="cta">
          <a href="https://dashboard.razorpay.com/app/disputes/${encodeURIComponent(d.disputeId)}" class="button">${t('dispute.respond')}</a>
          ${d.orderId ? `<p><a href="${adminBase}/orders/${d.orderId}/view">${t('dispute.viewOrder')}</a></p>` : ''}
        </div>
      `,
      }),
      kind: 'admin_notification',
      templateName: 'payment_dispute_admin',
      entityType: 'payment_disputes',
      entityId: d.disputeId,
      locale: m.locale,
    })
  })
}

/** Razorpay reports an outage for a payment method customers use. */
export async function sendPaymentDowntimeEmail(d: { label: string; severity: string | null; beganAt: string | null }) {
  const [list, brand] = await Promise.all([getAdminNotificationEmails(), currentBrandNameAsync()])
  const from = adminMailFrom()
  return sendStaffMail(list, 'email', async (to, m) => {
    const { t, f } = m
    const began = d.beganAt ? f.date(d.beganAt, { dateStyle: 'medium', timeStyle: 'short' }) : ''
    const severity = d.severity ? escapeHtml(d.severity) : ''
    const outage = severity && began ? 'severitySince' : severity ? 'severity' : began ? 'since' : 'outage'
    return sendAuditedMail({
      from,
      to,
      subject: t('downtime.subject', { method: d.label }),
      html: mailShell({
        brand,
        ...m.frame,
        kicker: t('downtime.kicker'),
        title: t('downtime.title', { method: d.label }),
        content: `
        <div class="warning">
          <p style="margin: 0;">${t(`downtime.${outage}`, { severity, began })}</p>
        </div>
        <p>${t('downtime.banner')}</p>
      `,
      }),
      kind: 'admin_notification',
      templateName: 'payment_downtime_admin',
      locale: m.locale,
    })
  })
}

/**
 * A message from the store team to a customer. 'message' frames the text under the subject in a box;
 * 'template' sends a library template's body as written (it carries its own greeting and headline)
 * inside the store's header and footer; 'raw' sends the body as written with neither.
 */
export async function adminContactHtml(subject: string, message: string, opts: { isHtml?: boolean; layout?: 'template' | 'message' | 'raw'; preheader?: string; mail?: Mail } = {}) {
  const messageHtml = opts.isHtml ? message : message.replace(/</g, '&lt;').replace(/>/g, '&gt;')
  if (opts.layout === 'raw') return bareEmailDoc(messageHtml, opts.preheader)
  const [contactLine, brand, address] = await Promise.all([storeContactLine(), currentBrandNameAsync(), storeAddressLine()])
  const asTemplate = opts.layout === 'template'
  return mailShell({
    brand,
    ...opts.mail?.frame,
    kicker: asTemplate ? undefined : (opts.mail?.t('adminContact.kicker') ?? 'Message from our team'),
    title: asTemplate ? undefined : subject,
    preheader: opts.preheader || undefined,
    extraCss: `
      .message-box { background-color: #fff; border-left: 4px solid #2563eb; padding: 20px; border-radius: 4px; margin: 20px 0;${opts.isHtml ? '' : ' white-space: pre-wrap;'} }
    `,
    content: asTemplate ? messageHtml : `<div class="message-box">${messageHtml}</div>`,
    footerLines: [address, contactLine],
  })
}

export async function sendAdminContactEmail(
  email: string,
  name: string,
  subject: string,
  message: string,
  opts: { isHtml?: boolean; layout?: 'template' | 'message' | 'raw'; preheader?: string; entityType?: string; entityId?: string } = {}
) {
  try {
    // The words are the sender's; only the frame around them follows the customer's language.
    const m = await mailFor('email', { kind: 'customer', email })
    const info = await sendAuditedMail({
      from: await customerMailFromAsync(),
      to: email,
      subject,
      html: await adminContactHtml(subject, message, { ...opts, mail: m }),
      locale: m.locale,
      kind: 'admin_notification',
      templateName: 'admin_contact',
      ...(opts.entityType && opts.entityId ? { entityType: opts.entityType, entityId: opts.entityId } : {}),
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendSupportEscalationEmail(p: {
  customerName: string
  customerEmail: string | null
  customerPhone?: string | null
  sessionId: string
  ticket: string | null
  reason: string | null
  summary: string | null
  channel: string
  adminEmails: string[]
}): Promise<{ success: boolean; error?: unknown }> {
  const chatLink = `${await currentAdminBaseUrlAsync()}/support?s=${p.sessionId}`
  const recipients = p.adminEmails.length > 0 ? p.adminEmails : [platformAdminEmail()]
  const brand = await currentBrandNameAsync()
  const row = (k: string, v: string | null | undefined) => (v ? `<p style="margin:0 0 6px"><strong>${k}</strong> ${escapeHtml(v)}</p>` : '')

  try {
    const from = await customerMailFromAsync()
    await sendStaffMail(recipients.join(', '), 'email', async (to, m) => {
      const { t } = m
      return sendAuditedMail({
        from,
        to,
        subject: p.ticket
          ? t('supportEscalation.subjectTicket', { ticket: p.ticket, name: p.customerName })
          : t('supportEscalation.subject', { name: p.customerName }),
        html: mailShell({
          brand,
          ...m.frame,
          kicker: t('core.adminNotification'),
          title: t('supportEscalation.title'),
          content: `
          <p>${t('supportEscalation.handedOver')}</p>
          <div class="info">
            ${row(t('supportEscalation.customer'), p.customerName)}${row(t('core.email'), p.customerEmail)}${row(t('core.phone'), p.customerPhone)}
            ${row(t('supportEscalation.ticket'), p.ticket)}${row(t('supportEscalation.channel'), p.channel)}${row(t('supportEscalation.why'), p.reason)}
          </div>
          ${p.summary ? `<p><strong>${t('supportEscalation.summary')}</strong></p><p>${escapeHtml(p.summary)}</p>` : ''}
          <div class="cta"><a href="${chatLink}" class="button">${t('core.openChat')}</a></div>
        `,
          footerLines: [t('supportEscalation.footer', { brand })],
        }),
        kind: 'support',
        templateName: 'support_escalation',
        entityType: 'support_session',
        entityId: p.sessionId,
        locale: m.locale,
      })
    })
    return { success: true }
  } catch (error) {
    return { success: false, error }
  }
}

/** A support agent joined or replied while the customer was away from the chat. */
export async function sendSupportReplyEmail(p: {
  customerName: string
  customerEmail: string
  agentName: string
  ticket: string | null
  preview: string | null
  joined: boolean
  userId: string
  sessionId: string
  chatPath?: string
}): Promise<{ success: boolean; error?: unknown }> {
  const m = await mailFor('email', { kind: 'customer', userId: p.userId, email: p.customerEmail })
  const { t } = m
  const chatLink = `${await storeBaseUrlAsync()}${m.href(p.chatPath ?? '/support')}`
  const brand = await currentBrandNameAsync()
  const title = t(`supportReply.${p.joined ? 'joined' : 'replied'}`, { agent: p.agentName })
  const preview = p.preview ? escapeHtml(p.preview.length > 400 ? `${p.preview.slice(0, 400)}…` : p.preview) : ''
  try {
    await sendAuditedMail({
      from: await customerMailFromAsync(),
      to: p.customerEmail,
      subject: p.ticket ? t('supportReply.subjectTicket', { title, ticket: p.ticket }) : title,
      html: mailShell({
        brand,
        ...m.frame,
        kicker: t('core.support'),
        title: p.customerName ? t('supportReply.hi', { name: p.customerName }) : t('supportReply.hiThere'),
        content: `
          <p>${escapeHtml(title)}.</p>
          ${preview ? `<div class="info"><p style="margin:0;white-space:pre-wrap">${preview}</p></div>` : ''}
          <div class="cta"><a href="${chatLink}" class="button">${t('core.openChat')}</a></div>
          ${p.ticket ? `<p class="muted">${t('supportReply.ticket', { ticket: escapeHtml(p.ticket) })}</p>` : ''}
        `,
        footerLines: [t('supportReply.footer', { brand })],
      }),
      kind: 'support',
      templateName: 'support_reply',
      userId: p.userId,
      entityType: 'support_session',
      entityId: p.sessionId,
      locale: m.locale,
    })
    return { success: true }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendAgentConnectedEmail(
  customerName: string,
  customerEmail: string,
  agentName: string
): Promise<{ success: boolean; error?: unknown }> {
  const appUrl = await storeBaseUrlAsync()
  const brand = await currentBrandNameAsync()
  const m = await mailFor('email', { kind: 'customer', email: customerEmail })
  const { t } = m
  const chatLink = `${appUrl}${m.href('/support')}`

  const mailOptions = {
    from: await customerMailFromAsync(),
    to: customerEmail,
    subject: t('agentConnected.subject'),
    html: mailShell({
      brand,
      ...m.frame,
      kicker: t('core.support'),
      title: t('agentConnected.title', { name: customerName }),
      content: `
        <p>${t('agentConnected.joined')}</p>
        <div class="info">
          <p style="margin:0"><strong>${t('agentConnected.agent')}</strong> ${agentName}</p>
        </div>
        <p>${t('agentConnected.clickBelow')}</p>
        <div class="cta"><a href="${chatLink}" class="button">${t('agentConnected.cta')}</a></div>
        <p class="muted">${t('agentConnected.close')}</p>
      `,
    }),
  }

  try {
    await sendAuditedMail({
      ...mailOptions,
      kind: 'support',
      templateName: 'agent_connected',
      locale: m.locale,
    })
    return { success: true }
  } catch (error) {
    return { success: false, error }
  }
}
