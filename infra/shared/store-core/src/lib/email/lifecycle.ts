import 'server-only'
import {
  sendAuditedMail,
  mailShell,
  storeName,
  escapeHtml,
  createAdminNotification,
  getAdminNotificationEmails,
  customerMailFromAsync,
  adminMailFrom,
  currentBrandNameAsync,
  currentAdminBaseUrlAsync,
  platformAdminEmail,
  storeContactLine,
  storeBaseUrlAsync,
  type AnnouncementProduct,
} from './shared'
import { customerBaseUrlForOrder, orderUrlById, orderUrlByNumber } from '@/lib/shared/customer-links'
import { mailFor, sendStaffMail } from './recipient'
import { moneyText } from '@/lib/orders/store-money'
import { packWords, type PackLine } from '@/lib/orders/pack-text'
import { getTranslator } from '@jeffi/i18n/load'
import { unitSymbol } from '@jeffi/api-contracts/src/unit-symbol'

export async function sendOrderAutoCancelledEmail(
  customerEmail: string,
  customerName: string,
  orderNumber: string,
  orderId: string,
  orderType: string,
  orderTotal: number,
  redirectPath: string
) {
  const contactLine = await storeContactLine()
  // The cart or product on the customer's own store (business portal for a business customer).
  const baseUrl = await customerBaseUrlForOrder(orderId)
  const brand = await currentBrandNameAsync()
  const m = await mailFor('email.orderCancelled', { kind: 'customer', email: customerEmail })
  const { t, f } = m
  const link = await m.url(`${baseUrl}${redirectPath}`)
  const isDirect = orderType === 'direct'
  const ctaLabel = isDirect ? t('placeAgain') : t('returnToCart')
  const bodyMessage = isDirect ? t('directBody') : t('cartBody')

  const mailOptions = {
    from: await customerMailFromAsync(),
    to: customerEmail,
    subject: t('subject', { number: orderNumber }),
    html: mailShell({
      brand,
      ...m.frame,
      kicker: t('kicker'),
      title: t('title'),
      extraCss: `
        .badge { background-color: #ef4444; color: white; font-size: 18px; font-weight: bold; text-align: center; padding: 15px 20px; border-radius: 8px; margin: 20px 0; text-transform: uppercase; }
        .amount-box { background-color: white; padding: 20px; border-radius: 8px; margin: 20px 0; text-align: center; }
        .amount { font-size: 28px; font-weight: bold; color: #2563eb; }
      `,
      content: `
        <p>${t('greeting', { name: customerName ?? '' })}</p>
        <div class="badge">${t('badge')}</div>
        <p>${bodyMessage}</p>
        <div class="amount-box">
          <p style="margin:0;color:#666;">${t('orderNumber')}</p>
          <div style="font-size:18px;font-weight:bold;">${orderNumber}</div>
          <p style="margin:10px 0 0;color:#666;">${t('amount')}</p>
          <div class="amount">${f.money(orderTotal)}</div>
        </div>
        <div class="warning">
          <strong>${t('whatHappened')}</strong><br>
          ${t('explain')}
        </div>
        <div class="cta">
          <a href="${link}" class="button" style="color:#ffffff;">${ctaLabel}</a>
        </div>
        <p style="margin-top:25px;">${t('contact')}</p>
      `,
      footerLines: [contactLine || t('needHelp'), `&copy; ${new Date().getFullYear()} ${brand}`],
    }),
  }

  try {
    const info = await sendAuditedMail({
      ...mailOptions,
      kind: 'order',
      templateName: 'order_auto_cancelled',
      entityType: 'orders',
      entityId: orderId ?? null,
      metadata: { orderNumber, orderType, orderTotal },
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendOrderAutoCancelledAdminNotification(order: any, redirectPath: string) {
  const adminEmail = await getAdminNotificationEmails()
  createAdminNotification({
    type: 'order_auto_cancelled',
    category: 'orders',
    title: `Auto-cancelled — ${order.order_number}`,
    message: `Payment window expired for ${order.customer_name || 'customer'}`,
    link: `/admin/orders/${order.id}`,
    entityType: 'order',
    entityId: String(order.id),
    severity: 'warning',
    scope: 'orders:read',
  }).catch(() => {})
  const baseUrl = await currentAdminBaseUrlAsync()
  const total = parseFloat(order.total_amount || 0)
  const brand = await currentBrandNameAsync()

  try {
    const info = await sendStaffMail(adminEmail, 'email.orderCancelledAdmin', async (to, m) => {
      const { t, f } = m
      const row = (label: string, value: string) => `<tr><td class="label">${label}</td><td>${value}</td></tr>`
      const html = mailShell({
        brand,
        ...m.frame,
        kicker: t('kicker'),
        title: t('title'),
        extraCss: `
        .badge { background-color: #ef4444; color: white; font-size: 16px; font-weight: bold; text-align: center; padding: 12px; border-radius: 8px; margin: 15px 0; }
        td.label { color: #666; width: 40%; }
      `,
        content: `
        <div class="badge">${t('badge')}</div>
        <p>${t('intro')}</p>
        <table class="rows">
          ${row(t('orderNumber'), `<strong>${order.order_number}</strong>`)}
          ${row(t('customer'), `${order.customer_name || ''} &lt;${order.customer_email || ''}&gt;`)}
          ${row(t('orderType'), order.order_type || 'cart')}
          ${row(t('amount'), f.money(total))}
          ${row(t('redirectedTo'), redirectPath)}
        </table>
        <p>${t('released')} ${order.order_type === 'direct' ? t('notRestored') : t('restored')}</p>
        <div class="cta">
          <a href="${baseUrl}/orders/${order.id}" class="button" style="color:#ffffff;">${t('view')}</a>
        </div>
      `,
      })
      return sendAuditedMail({
        from: adminMailFrom(),
        to,
        subject: t('subject', { number: order.order_number }),
        html,
        kind: 'admin_notification',
        templateName: 'order_auto_cancelled_admin',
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

export async function sendOrderDelayNotification(args: {
  toEmail: string
  customerName: string
  orderNumber: string
  delayDays: number
  reason: string
}) {
  const { toEmail, customerName, orderNumber, delayDays, reason } = args
  const brand = await currentBrandNameAsync()
  const m = await mailFor('email.orderDelay', { kind: 'customer', email: toEmail })
  const { t, f } = m
  const orderPage = await orderUrlByNumber(orderNumber)
  const orderLink = orderPage ? await m.url(orderPage) : orderPage
  const days = { count: delayDays, days: f.number(delayDays), number: orderNumber }
  // The assistant passes 'there' for a customer with no name.
  const greeting = customerName && customerName !== 'there' ? t('greeting', { name: customerName }) : t('greetingNoName')
  const subject = t('subject', { brand, number: orderNumber })
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('kicker'),
    title: subject,
    content: `
      <p>${greeting}</p>
      <p>${t.markup('body', { ...days, strong: chunks => `<strong>${chunks}</strong>` })}</p>
      <p><strong>${t('reason')}</strong> ${reason}</p>
      <p>${t('sorry')}</p>
      ${orderLink ? `<div class="cta"><a href="${orderLink}" class="button" style="color:#ffffff;">${t('view')}</a></div>` : ''}
      <p>${t('questions')}</p>
      <p style="margin:24px 0 0;color:#475569;">${t('thanks')}<br>${t('team', { brand })}</p>
    `,
  })
  const text = `${greeting}

${t('textBody', days)}

${t('reason')} ${reason}

${t('textSorry')}${orderLink ? `\n\n${t('textView', { link: orderLink })}` : ''}

${t('textQuestions')}

— ${t('team', { brand })}`

  try {
    const info = await sendAuditedMail({
      from: await customerMailFromAsync(),
      to: toEmail,
      subject,
      html,
      text,
      kind: 'order',
      templateName: 'order_delay',
      entityType: 'orders',
      entityId: null,
      metadata: { orderNumber, delayDays, reason },
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendProductAnnouncementEmail(args: {
  toEmail: string
  customerName?: string
  subject: string
  intro: string
  products: AnnouncementProduct[]
}) {
  const { toEmail, customerName, subject, intro, products } = args
  const siteUrl = await storeBaseUrlAsync()
  const brand = await currentBrandNameAsync()
  const m = await mailFor('email.announcement', { kind: 'customer', email: toEmail })
  const { t } = m
  const productUrl = (slug: string) => `${siteUrl}${m.href(`/products/${slug}`)}`
  const homeUrl = m.locale === m.defaultLocale ? siteUrl : `${siteUrl}${m.href('/')}`
  const card = await getTranslator(m.locale, 'ui.productCard')
  // i18n-keys: ui.productCard.fromPrice
  const priceOf = (p: AnnouncementProduct) => {
    const price = moneyText(p.price, m.region?.currency) + (p.pack ? ` / ${unitSymbol(p.pack)}` : '')
    return p.price_varies ? card('fromPrice', { price }) : price
  }
  const cleanIntro = intro
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\(https?:[^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  const cards = products
    .map(
      p => `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 16px;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;background:#ffffff;">
      <tr>
        ${p.primary_image_url ? `<td width="120" style="vertical-align:top;padding:12px;"><img src="${escapeHtml(p.primary_image_url)}" alt="" width="100" height="100" style="display:block;border-radius:6px;object-fit:cover;"></td>` : ''}
        <td style="padding:14px 16px 14px ${p.primary_image_url ? '0' : '16px'};vertical-align:top;">
          <a href="${productUrl(escapeHtml(p.slug))}" style="text-decoration:none;color:#1a3a4a;font-weight:600;font-size:15px;">${escapeHtml(p.name)}</a>
          ${p.short_description ? `<p style="margin:4px 0 6px;color:#475569;font-size:13px;line-height:1.4;">${escapeHtml(p.short_description.slice(0, 140))}</p>` : ''}
          <p style="margin:6px 0 0;font-weight:600;color:#0f172a;font-size:14px;">${escapeHtml(priceOf(p))}</p>
        </td>
      </tr>
    </table>`
    )
    .join('')

  const greeting = (name: (v: string) => string) => (customerName ? t('greeting', { name: name(customerName) }) : t('greetingNoName'))
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('kicker'),
    title: subject,
    content: `
      <p style="margin:0 0 12px;font-size:15px;">${greeting(escapeHtml)}</p>
      <p style="margin:0 0 18px;font-size:15px;line-height:1.5;color:#334155;">${escapeHtml(cleanIntro)}</p>
      ${cards}
      <p class="muted">${t.markup('catalogue', { store: escapeHtml(brand), link: chunks => `<a href="${homeUrl}" style="color:#2563eb;">${chunks}</a>` })}</p>
    `,
    footerLines: [t('optOut', { store: escapeHtml(brand) })],
  })

  const textProducts = products.map(p => `• ${p.name} — ${priceOf(p)}\n  ${productUrl(p.slug)}`).join('\n\n')
  const text = `${greeting(v => v)}\n\n${cleanIntro}\n\n${textProducts}\n\n${t('textCatalogue', { url: homeUrl })}\n\n— ${brand}`

  try {
    const info = await sendAuditedMail({
      from: await customerMailFromAsync(),
      to: toEmail,
      subject,
      html,
      text,
      kind: 'campaign',
      templateName: 'product_announcement',
      metadata: { productCount: products.length, productIds: products.map(p => p.id) },
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

// Admin-initiated post-order variant/sub-variant change awaiting customer approval.
// Shows old → new variant, the price difference (refund owed / extra due /
// COD-adjusted total), and a link to confirm on the order page.
export async function sendVariantChangeRequestedEmail(params: {
  customerEmail: string
  customerName: string
  orderNumber: string
  orderId: string
  oldVariantName: string | null
  newVariantName: string | null
  priceDiff: number
  settlementType: 'refund' | 'collect' | 'cod_adjust' | 'none'
  newTotal: number
}): Promise<{ success: boolean; messageId?: string; error?: unknown }> {
  const from = await customerMailFromAsync()
  const brand = await currentBrandNameAsync()
  const m = await mailFor('email.variantChange', { kind: 'customer', email: params.customerEmail })
  const { t, f } = m
  const orderUrl = await m.url(await orderUrlById(params.orderId))
  const strong = (chunks: string) => `<strong>${chunks}</strong>`
  const diff = f.money(Math.abs(params.priceDiff))
  const diffLine =
    params.settlementType === 'refund'
      ? t.markup('refund', { amount: diff, strong })
      : params.settlementType === 'collect'
        ? t.markup('collect', { amount: diff, strong })
        : params.settlementType === 'cod_adjust'
          ? t.markup('codAdjust', { amount: f.money(params.newTotal), strong })
          : t('noChange')

  const subject = t('subject', { number: params.orderNumber })
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('kicker'),
    title: t('title'),
    content: `
      <p>${params.customerName ? t('greeting', { name: params.customerName }) : t('greetingNoName')}</p>
      <p>${t.markup('intro', { number: params.orderNumber, strong })}</p>
      <div class="card">
        <p style="margin:0 0 6px;"><span style="color:#6b7280;">${t('current')}</span> ${params.oldVariantName || '&#8212;'}</p>
        <p style="margin:0;"><span style="color:#6b7280;">${t('proposed')}</span> <strong>${params.newVariantName || '&#8212;'}</strong></p>
      </div>
      <p>${diffLine}</p>
      <div class="cta">
        <a href="${orderUrl}" class="button">${escapeHtml(t('cta'))}</a>
      </div>
      <p class="muted" style="text-align:center;">${t('later')}</p>
    `,
  })

  try {
    const info = await sendAuditedMail({
      from,
      to: params.customerEmail,
      subject,
      html,
      kind: 'variant_change_requested',
      templateName: 'variant_change_requested',
      entityType: 'orders',
      entityId: params.orderId,
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendOrderAdjustmentEmail(params: {
  customerEmail: string
  customerName: string
  orderNumber: string
  orderId: string
  /** `packs`: the lines before and after, for the pieces they hold. */
  changes: Array<{ action: 'switch' | 'remove' | 'quantity'; from: string; to: string | null; packs?: [PackLine, PackLine | null] }>
  netDiff: number
  settlementType: 'refund' | 'collect' | 'cod_adjust' | 'none'
  newTotal: number
  /** Not paid yet: what they pay instead of oldTotal. */
  oldTotal?: number
  unpaid?: boolean
  /** No account: the order page won't open for them, so they answer by reply or phone. */
  guest?: boolean
}): Promise<{ success: boolean; messageId?: string; error?: unknown }> {
  const from = await customerMailFromAsync()
  const brand = await currentBrandNameAsync()
  const m = await mailFor('email', { kind: 'customer', email: params.customerEmail })
  const { t, f } = m
  const orderUrl = await m.url(await orderUrlById(params.orderId))
  const strong = (chunks: string) => `<strong>${chunks}</strong>`
  const amount = f.money(Math.abs(params.netDiff))
  const money =
    params.settlementType === 'refund'
      ? t.markup('orderAdjustment.refund', { amount, strong })
      : params.settlementType === 'collect'
        ? t.markup('orderAdjustment.collect', { amount, strong })
        : params.settlementType === 'cod_adjust'
          ? t.markup('orderAdjustment.codAdjust', { amount: f.money(params.newTotal), strong })
          : params.unpaid && params.oldTotal != null && params.oldTotal !== params.newTotal
            ? t.markup('orderAdjustment.unpaidPays', { amount: f.money(params.newTotal), before: f.money(params.oldTotal), strong })
            : t('orderAdjustment.noChange')
  const packs = await packWords(m.locale, f.number)
  const held = (line?: PackLine | null) => {
    const pieces = line && packs.pieces(line)
    return pieces ? ` (${pieces})` : ''
  }
  const rows = params.changes
    .map(c =>
      c.action === 'remove'
        ? `<p style="margin:0 0 8px;"><span style="color:#ef4444;">${t('orderAdjustment.removed')}</span> ${c.from}${held(c.packs?.[0])}</p>`
        : `<p style="margin:0 0 8px;"><span style="color:#6b7280;">${c.action === 'quantity' ? t('orderAdjustment.quantity') : t('orderAdjustment.replace')}</span> ${c.from}${held(c.packs?.[0])} &#8594; <strong>${c.to}${held(c.packs?.[1])}</strong></p>`
    )
    .join('')
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('variantChange.kicker'),
    title: t('orderAdjustment.title'),
    content: `
      <p>${params.customerName ? t('variantChange.greeting', { name: params.customerName }) : t('variantChange.greetingNoName')}</p>
      <p>${t.markup('orderAdjustment.intro', { number: params.orderNumber, strong })}</p>
      <div class="card">${rows}</div>
      <p>${money}</p>
      ${params.guest
        ? `<p>${t('orderAdjustment.answerNoAccount')}</p>`
        : `<div class="cta"><a href="${orderUrl}" class="button">${escapeHtml(t('variantChange.cta'))}</a></div>
      <p class="muted" style="text-align:center;">${t('orderAdjustment.later')}</p>`}
    `,
  })
  try {
    const info = await sendAuditedMail({
      from,
      to: params.customerEmail,
      subject: t('orderAdjustment.subject', { number: params.orderNumber }),
      html,
      kind: 'variant_change_requested',
      templateName: 'order_adjustment_requested',
      entityType: 'orders',
      entityId: params.orderId,
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

/**
 * Operational report for background jobs (marketplace syncs and similar).
 *
 * These used to build their own nodemailer transport and send bare <h2>/<ul> HTML, so they
 * looked nothing like the rest of the system's mail and — because they bypassed the audited
 * sender — never appeared in /admin/audit?tab=mail_log. Services should not send mail
 * themselves; they describe what happened and the email service renders and records it.
 */
export async function sendOperationalReport(opts: {
  title: string
  startedAt?: string
  finishedAt?: string
  stats?: Record<string, string | number>
  errors?: { sku: string; error: string }[]
  kind?: string
}): Promise<void> {
  const { sendAuditedMail } = await import('@/lib/shared/mail-audit')
  const esc = (t: unknown) =>
    String(t ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')

  const to = (await import('@/lib/catalog/brand')).platformAdminEmail()
  const m = await mailFor('email.opsReport', { kind: 'controller', email: to })
  const { t, f } = m
  const errs = opts.errors ?? []
  const shown = errs.slice(0, 20)
  const rows = Object.entries(opts.stats ?? {})
    .map(
      ([k, v]) => `<tr><td style="padding:4px 14px 4px 0;color:#6b7280">${esc(k)}</td>
        <td style="padding:4px 0;font-weight:bold;color:#111827">${esc(v)}</td></tr>`
    )
    .join('')

  const errorBlock = shown.length
    ? `<h3 style="margin:22px 0 8px;font-size:14px;color:#111827">${t('errors')}</h3>
       <ul style="margin:0;padding-left:18px;color:#374151;font-size:13px;line-height:1.7">
         ${shown.map(e => `<li><strong>${esc(e.sku)}</strong>: ${esc(e.error)}</li>`).join('')}
       </ul>
       ${errs.length > shown.length ? `<p style="color:#6b7280;font-size:12px">${t('more', { count: f.number(errs.length - shown.length) })}</p>` : ''}`
    : `<p style="color:#059669;font-size:13px;margin:18px 0 0">${t('noErrors')}</p>`

  const subject = errs.length
    ? t('subjectErrors', { store: storeName(), title: opts.title, count: errs.length, errors: f.number(errs.length) })
    : t('subject', { store: storeName(), title: opts.title })

  await sendAuditedMail({
    to,
    from: adminMailFrom(),
    subject,
    kind: opts.kind ?? 'operational_report',
    locale: m.locale,
    html: mailShell({
      brand: storeName(),
      ...m.frame,
      kicker: t('kicker'),
      title: opts.title,
      content: `
        <table style="border-collapse:collapse;font-size:13px">
          ${opts.startedAt ? `<tr><td style="padding:4px 14px 4px 0;color:#6b7280">${t('started')}</td><td style="padding:4px 0;color:#111827">${esc(opts.startedAt)}</td></tr>` : ''}
          ${opts.finishedAt ? `<tr><td style="padding:4px 14px 4px 0;color:#6b7280">${t('finished')}</td><td style="padding:4px 0;color:#111827">${esc(opts.finishedAt)}</td></tr>` : ''}
          ${rows}
        </table>
        ${errorBlock}
      `,
      footerLines: [t('footer', { store: esc(storeName()) })],
    }),
  })
}
