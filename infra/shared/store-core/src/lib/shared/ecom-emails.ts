import nodemailer from 'nodemailer'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { platformAdminEmail, tenantNoReplyAddress, tenantCampaignAddress } from '@/lib/catalog/brand'
import { mailShell } from '@/lib/shared/mail-template'
import { mailFor, type Mail } from '@/lib/email/recipient'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { getTranslator } from '@jeffi/i18n/load'
import { TIME_ZONE, formatMoney, type Locale, type Translate } from '@jeffi/i18n'

// Ecom onboarding transactional email.
// Platform sender: ecommerce@jeffistores.in — every platform/tenant communication.
// Tenant sender:   noreply-{slug}@jeffistores.in (order comms once the store is live)
// Campaign sender: campaigns-{slug}@jeffistores.in (Pro+ only, marketing)
//
// The SES domain identity for jeffistores.in covers all *@jeffistores.in addresses,
// so no per-tenant SES identity registration is needed.
//
// Each mail goes out in the owner's saved language; mails to the platform inbox in that controller account's.

const transporter = nodemailer.createTransport({
  host: 'email-smtp.us-east-1.amazonaws.com',
  port: 465,
  secure: true,
  auth: {
    user: process.env.SES_SMTP_USER,
    pass: process.env.SES_SMTP_PASSWORD,
  },
})

const PLATFORM_BRAND = 'Jeffi Commerce'
const PLATFORM_ADDRESS = process.env.ECOM_FROM_EMAIL || 'ecommerce@jeffistores.in'
const PLATFORM_FROM = `"${PLATFORM_BRAND}" <${PLATFORM_ADDRESS}>`
// Was a personal gmail hardcoded as the default, so any environment without ADMIN_EMAIL set
// mailed platform notifications to an individual instead of the administrative mailbox.
const PLATFORM_ADMIN = platformAdminEmail()
const SUPPORT_ADDRESS = PLATFORM_ADDRESS

/**
 * Sender name is the store's real name when we have it; otherwise the slug with "Store"
 * appended, since a bare slug ("acme") reads like a mistake in an inbox.
 */
function senderName(slug: string, displayName?: string | null): string {
  return displayName?.trim() || `${slug} Store`
}

export function tenantNoReplyEmail(slug: string, displayName?: string | null): string {
  return `"${senderName(slug, displayName)}" <${tenantNoReplyAddress(slug)}>`
}

export function tenantCampaignEmail(slug: string, displayName?: string | null): string {
  return `"${senderName(slug, displayName)}" <${tenantCampaignAddress(slug)}>`
}

interface Row {
  label: string
  value: string
}

function detailTable(rows: Row[]): string {
  const cells = rows
    .map(
      ({ label, value }) => `
    <tr><th>${label}</th><td>${value}</td></tr>`
    )
    .join('')
  return `<table class="rows" cellpadding="0" cellspacing="0" width="100%">${cells}</table>`
}

function button(href: string, label: string): string {
  return `<div class="cta"><a href="${href}" class="button" style="color:#ffffff;">${label}</a></div>`
}

function notice(text: string, tone: 'info' | 'warn' = 'info'): string {
  return `<div class="${tone === 'warn' ? 'danger' : 'info'}">${text}</div>`
}

const SITE_LINE = `<a href="https://ecom.jeffistores.in" style="color:#666;">ecom.jeffistores.in</a>`
const mailTo = (address: string) => (chunks: string) => `<a href="mailto:${address}" style="color:#666;">${chunks}</a>`
const strong = (chunks: string) => `<strong>${chunks}</strong>`

/** A mail's own words (`m.t`) and the ones these mails share, both in the recipient's language. */
type Words = { m: Mail; chrome: Translate }

async function wordsFor(namespace: string, kind: 'owner' | 'controller', email: string, preferred?: Locale): Promise<Words> {
  const m = await mailFor(namespace, { kind, email, preferred })
  return { m, chrome: await getTranslator(m.locale, 'email.platform') }
}

const greeting = ({ chrome }: Words, name: string | null) => (name == null ? chrome('greetingThere') : chrome('greeting', { name }))

// For staff, so on India's clock (the server's is UTC). English keeps its own format.
const received = (m: Mail) => (m.locale === 'en' ? new Date().toLocaleString('en-IN', { timeZone: TIME_ZONE }) : m.f.dateTime(new Date()))

/** Preheader = the preview line clients show next to the subject. */
function baseHtml({ m, chrome }: Words, preheader: string, title: string, body: string): string {
  return mailShell({
    brand: PLATFORM_BRAND,
    ...m.frame,
    kicker: chrome('kicker'),
    title,
    content: body,
    footerLines: [SITE_LINE, chrome.markup('footerReply', { email: SUPPORT_ADDRESS, link: mailTo(SUPPORT_ADDRESS) })],
    preheader,
  })
}

/** Removes every match, repeating until none is left (a removal can join the halves of another). */
function stripAll(s: string, re: RegExp): string {
  for (let prev = ''; prev !== s; ) {
    prev = s
    s = s.replace(re, '')
  }
  return s
}

/** Crude HTML-to-text for the multipart alternative — improves deliverability. */
function toText(html: string): string {
  const breaks = stripAll(html, /<style[\s\S]*?<\/style>/gi)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|tr|h1|h2|div|table)>/gi, '\n')
    .replace(/<\/th>/gi, ': ')
  return stripAll(breaks, /<[^>]+>/g)
    .replace(/&middot;/g, '·')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map(l => l.trim())
    .join('\n')
    .trim()
}

async function send(
  { locale }: Mail,
  to: string,
  subject: string,
  html: string,
  attachments?: Array<{ filename: string; content: Buffer; contentType: string }>,
  reply?: { to?: string | null; hint: boolean }
) {
  // Every outbound mail goes through the audited chokepoint so it is visible in
  // /admin/audit?tab=mail_log alongside the rest.
  await sendAuditedMail({
    kind: 'ecom',
    from: PLATFORM_FROM,
    replyTo: reply?.to || PLATFORM_ADDRESS,
    ...(reply ? { replyHint: reply.hint } : {}),
    to,
    subject,
    html,
    text: toText(html),
    locale,
    ...(attachments?.length ? { attachments } : {}),
  }).catch(e => {
    process.stderr.write(`[ecom-email] failed to send to ${to}: ${e?.message}\n`)
  })
}

/** A store owner's sign-up or sign-in code for the ecom portal, greeting them by name when there is one. */
export async function sendOwnerOTPEmail(email: string, otp: string, name?: string | null) {
  const who = name?.trim() || null
  const { m, chrome } = await wordsFor('email.owner.otp', 'owner', email)
  const values = { brand: PLATFORM_BRAND, code: otp }
  const html = mailShell({
    brand: PLATFORM_BRAND,
    ...m.frame,
    kicker: m.t('kicker'),
    title: m.t('title'),
    preheader: m.t('preheader', values),
    content: `
      <p>${who ? m.t('intro', { ...values, name: escHtml(who) }) : m.t('introThere', values)}</p>

      <div class="code-box">${otp}</div>

      <p>${m.t('enterIt', { host: 'ecom.jeffistores.in' })}</p>

      <div class="warning">
        <strong>${m.t('expires')}</strong>
        <br>
        <small>${m.t('keepPrivate')}</small>
      </div>

      <p>${m.t('ignore')}</p>
    `,
    footerLines: [SITE_LINE, chrome.markup('footerWrite', { email: PLATFORM_ADDRESS, link: mailTo(PLATFORM_ADDRESS) })],
  })
  try {
    const info = await sendAuditedMail({
      from: PLATFORM_FROM,
      to: email,
      subject: m.t('subject', values),
      html,
      // The code alone on its own line helps mail clients offer "Copy code".
      text: `${who ? m.t('textIntro', { ...values, name: who }) : m.t('textIntroThere', values)}\n\n${otp}\n\n${m.t('textExpiry')}`,
      kind: 'otp',
      templateName: 'owner_otp',
      locale: m.locale,
      // The code stays out of the mail log.
      redactBody: true,
      entityType: null,
      entityId: null,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

// Sent before approval, so it assumes payment: the administrator picks Mandatory or Optional at approval. A store abroad
// starts Optional.
export async function sendKycSubmittedEmail(owner: { email: string; name: string | null }, abroad = false) {
  const w = await wordsFor('email.owner.kycSubmitted', 'owner', owner.email)
  const html = baseHtml(
    w,
    w.m.t('preheader'),
    w.m.t('title'),
    `
    <p style="margin:0 0 14px;">${greeting(w, owner.name)}</p>
    <p style="margin:0 0 14px;">${w.m.t('thanks', { brand: PLATFORM_BRAND })}</p>
    ${notice(abroad ? w.m.t.markup('timingAbroad', { strong }) : w.m.t.markup('timing', { strong }))}
    <p style="margin:0;">${w.m.t('next')}</p>
  `
  )
  await send(w.m, owner.email, w.m.t('subject', { brand: PLATFORM_BRAND }), html)

  const a = await wordsFor('email.controllerStaff.merchantApplication', 'controller', PLATFORM_ADMIN)
  const adminHtml = baseHtml(
    a,
    a.m.t('preheader'),
    a.m.t('title'),
    `
    ${detailTable([
      { label: a.chrome('row.applicant'), value: owner.name ?? '—' },
      { label: a.chrome('row.email'), value: owner.email },
      { label: a.chrome('row.received'), value: received(a.m) },
    ])}
    <p style="margin:0;">${a.m.t('review')}</p>
  `
  )
  await send(a.m, PLATFORM_ADMIN, a.m.t('subject', { email: owner.email }), adminHtml)
}

/** checkoutUrl null = an Optional store: approval starts the build directly. */
/** A plan coupon's months paid at once (billing_subscriptions.coupon.first): the approval mail says what the first payment covers. */
export interface FirstPaymentWords {
  code: string
  months: number
  firstPaise: number
  /** Each charge after it (yearly: the year's). */
  thenPaise: number
  yearly: boolean
  startsAt: string | null
}

/** An add-on a first checkout charges and gives back after its charges, with its coupon. */
export interface AddonBackWords {
  addon: string
  code: string
  months: number
  backPaise: number
  yearly: boolean
}

export async function sendKycApprovedEmail(
  owner: { email: string; name: string | null },
  tenant: { display_name: string; slug: string },
  checkoutUrl: string | null,
  firstPayment: FirstPaymentWords | null = null,
  addonBacks: AddonBackWords[] = []
) {
  const w = await wordsFor('email.owner.kycApproved', 'owner', owner.email)
  const verified = w.m.t.markup('verified', { store: tenant.display_name, strong })
  const storeRows = [
    { label: w.chrome('row.storeName'), value: tenant.display_name },
    { label: w.chrome('row.storeAddress'), value: `${tenant.slug}.jeffistores.in` },
  ]
  if (!checkoutUrl) {
    const html = baseHtml(
      w,
      w.m.t('building.preheader'),
      w.m.t('title'),
      `
    <p style="margin:0 0 14px;">${greeting(w, owner.name)}</p>
    <p style="margin:0 0 14px;">${verified}</p>
    ${detailTable([...storeRows, { label: w.chrome('row.status'), value: w.chrome('status.settingUp') }])}
    <p style="margin:0 0 14px;">${w.m.t('building.noPayment')}</p>
    <p class="muted" style="margin:0;">${w.m.t('building.whenLive')}</p>
  `
    )
    await send(w.m, owner.email, w.m.t('building.subject'), html)
    return
  }
  const html = baseHtml(
    w,
    w.m.t('payment.preheader'),
    w.m.t('title'),
    `
    <p style="margin:0 0 14px;">${greeting(w, owner.name)}</p>
    <p style="margin:0 0 14px;">${verified}</p>
    ${detailTable(storeRows)}
    <p style="margin:0 0 14px;">${w.m.t('payment.instructions')}</p>
    ${firstPayment ? `<p style="margin:0 0 14px;">${firstPaymentLine(w.m, firstPayment)}</p>` : ''}
    ${addonBacks.map(b => `<p style="margin:0 0 14px;">${addonBackLine(w.m, b, !!firstPayment)}</p>`).join('')}
    ${button(checkoutUrl, w.m.t('payment.cta'))}
    <p class="muted" style="margin:0;">${w.m.t('payment.afterwards')}</p>
  `
  )
  await send(w.m, owner.email, w.m.t('payment.subject'), html)
}

function firstPaymentLine(m: Mail, p: FirstPaymentWords): string {
  const money = (paise: number) => escHtml(formatPlatformMoney(paise / 100, { locale: m.locale, ...(paise % 100 === 0 ? { fractionDigits: 0 } : {}) }))
  const code = escHtml(p.code)
  const first =
    p.firstPaise === 0
      ? m.t.markup(p.yearly ? 'payment.coupon.freeYear' : 'payment.coupon.free', { code, months: p.months, strong })
      : m.t.markup(p.yearly ? 'payment.coupon.firstYear' : 'payment.coupon.first', { code, months: p.months, first: money(p.firstPaise), strong })
  const then = p.startsAt ? m.t.markup(p.yearly ? 'payment.coupon.thenYear' : 'payment.coupon.then', { then: money(p.thenPaise), date: escHtml(m.f.date(new Date(p.startsAt), { day: 'numeric', month: 'long', year: 'numeric' })), strong }) : ''
  return [first, then].filter(Boolean).join(' ')
}

/** An add-on charged at its price and given back after charges with its coupon (after a first payment: the next ones). */
function addonBackLine(m: Mail, b: AddonBackWords, afterFirst: boolean): string {
  const key = b.yearly ? (afterFirst ? 'payment.coupon.addonBackYearThen' : 'payment.coupon.addonBackYear') : afterFirst ? 'payment.coupon.addonBackThen' : 'payment.coupon.addonBack'
  const amount = escHtml(formatPlatformMoney(b.backPaise / 100, { locale: m.locale, ...(b.backPaise % 100 === 0 ? { fractionDigits: 0 } : {}) }))
  return m.t.markup(key, { addon: escHtml(b.addon), amount, code: escHtml(b.code), months: b.months, strong })
}

export async function sendKycRejectedEmail(owner: { email: string; name: string | null }, reason: string) {
  const w = await wordsFor('email.owner.kycRejected', 'owner', owner.email)
  const html = baseHtml(
    w,
    w.m.t('preheader'),
    w.m.t('title'),
    `
    <p style="margin:0 0 14px;">${greeting(w, owner.name)}</p>
    <p style="margin:0 0 14px;">${w.m.t('unable')}</p>
    ${notice(w.chrome.markup('reason', { reason, strong }), 'warn')}
    <p style="margin:0 0 14px;">${w.m.t('fix')}</p>
    <p style="margin:0;">${w.m.t('noPayment')}</p>
  `
  )
  await send(w.m, owner.email, w.m.t('subject'), html)
}

export async function sendPaymentConfirmedEmail(
  owner: { email: string; name: string | null },
  tenant: { display_name: string; slug: string; plan: string | null; billing_interval: string }
) {
  const w = await wordsFor('email.owner.paymentConfirmed', 'owner', owner.email)
  const code = `interval.${tenant.billing_interval}`
  const interval = w.chrome.has(code) ? w.chrome(code) : tenant.billing_interval
  const html = baseHtml(
    w,
    w.m.t('preheader'),
    w.m.t('title'),
    `
    <p style="margin:0 0 14px;">${greeting(w, owner.name)}</p>
    <p style="margin:0 0 14px;">${w.m.t.markup('received', { store: tenant.display_name, strong })}</p>
    ${detailTable([
      { label: w.chrome('row.store'), value: tenant.display_name },
      { label: w.chrome('row.storeAddress'), value: `${tenant.slug}.jeffistores.in` },
      { label: w.chrome('row.plan'), value: `${tenant.plan ?? 'Basic'} (${interval})` },
      { label: w.chrome('row.status'), value: w.chrome('status.provisioning') },
    ])}
    <p style="margin:0;">${w.m.t('next')}</p>
  `
  )
  await send(w.m, owner.email, w.m.t('subject', { store: tenant.display_name }), html)
}

export async function sendStoreLiveEmail(
  owner: { email: string; name: string | null },
  tenant: { display_name: string; slug: string; plan: string | null }
) {
  const w = await wordsFor('email.owner.storeLive', 'owner', owner.email)
  const store = tenant.display_name
  const adminUrl = `https://admin-${tenant.slug}.jeffistores.in`
  const storeUrl = `https://${tenant.slug}.jeffistores.in`
  const html = baseHtml(
    w,
    w.m.t('preheader', { store }),
    w.m.t('title', { store }),
    `
    <p style="margin:0 0 14px;">${greeting(w, owner.name)}</p>
    <p style="margin:0 0 14px;">${w.m.t('ready')}</p>
    ${detailTable([
      { label: w.chrome('row.storefront'), value: `<a href="${storeUrl}" style="color:#2563eb;">${storeUrl}</a>` },
      { label: w.chrome('row.adminPanel'), value: `<a href="${adminUrl}" style="color:#2563eb;">${adminUrl}</a>` },
      { label: w.chrome('row.plan'), value: tenant.plan ?? 'Basic' },
      { label: w.chrome('row.signInEmail'), value: owner.email },
    ])}
    ${button(adminUrl, w.m.t('cta'))}
    <p style="margin:0 0 14px;">${w.m.t.markup('signIn', { email: owner.email, strong })}</p>
    ${notice(w.m.t('certificate'))}
  `
  )
  await send(w.m, owner.email, w.m.t('subject', { store }), html)
}

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Jeffi's tax invoice for a plan charge, wallet top-up or site design, PDF attached. */
export async function sendPlatformInvoiceEmail(
  to: string,
  inv: { kind: 'subscription' | 'wallet_topup' | 'site_design'; number: string; store: string; description: string; taxable: number; gst: number; total: number; credited?: number; viewUrl: string; currency?: string },
  pdf: Buffer
) {
  const w = await wordsFor('email.owner.platformInvoice', 'owner', to)
  // An invoice in the store's own currency shows its amounts in it, in the owner's format.
  const money = (n: number) => (inv.currency && inv.currency !== 'INR' ? formatMoney(n, { currency: inv.currency, locale: w.m.locale }) : inr(n))
  const values = { number: inv.number, store: inv.store }
  const html = baseHtml(
    w,
    w.m.t(inv.kind === 'wallet_topup' ? 'preheaderTopup' : inv.kind === 'site_design' ? 'preheaderSiteDesign' : 'preheaderSubscription', values),
    w.m.t('title'),
    `
    <p style="margin:0 0 14px;">${w.m.t.markup('thanks', { store: inv.store, strong })}</p>
    ${detailTable([
      { label: w.chrome('row.invoice'), value: inv.number },
      { label: w.chrome('row.invoiceFor'), value: inv.description },
      ...(inv.credited != null ? [{ label: w.chrome('row.walletCredit'), value: money(inv.credited) }] : []),
      // An export invoice carries no GST: the total says it all.
      ...(inv.gst > 0 ? [{ label: w.chrome('row.taxableValue'), value: money(inv.taxable) }, { label: w.chrome('row.gst'), value: money(inv.gst) }] : []),
      { label: w.chrome('row.totalPaid'), value: money(inv.total) },
    ])}
    ${button(inv.viewUrl, w.m.t('cta'))}
  `
  )
  await send(w.m, to, w.m.t('subject', values), html, [{ filename: `${inv.number.replace(/\//g, '-')}.pdf`, content: pdf, contentType: 'application/pdf' }])
}

const serviceLabel = (m: Mail, services: string[]) => m.f.list(services.map(x => (x === 'messaging' ? 'Messaging API' : 'Documents API')))
const CONSOLE_URL = `https://ecom.${process.env.PLATFORM_DOMAIN || 'jeffistores.in'}/dashboard`

/** Messaging/Documents access requested (sign-up or an extra service): owner + platform admin. */
export async function sendServicesRequestedEmail(owner: { email: string; name: string | null }, workspace: string, services: string[]) {
  const w = await wordsFor('email.owner.servicesRequested', 'owner', owner.email)
  const what = serviceLabel(w.m, services)
  await send(w.m, owner.email, w.m.t('subject', { services: what }), baseHtml(
    w,
    w.m.t('preheader', { services: what }),
    w.m.t('title'),
    `
    <p style="margin:0 0 14px;">${greeting(w, owner.name)}</p>
    <p style="margin:0 0 14px;">${w.m.t.markup('thanks', { services: what, workspace, strong })}</p>
    ${notice(w.m.t.markup('timing', { strong }))}
    ${button(CONSOLE_URL, w.chrome('openConsole'))}
  `))
  const a = await wordsFor('email.controllerStaff.serviceRequest', 'controller', PLATFORM_ADMIN)
  const requested = serviceLabel(a.m, services)
  await send(a.m, PLATFORM_ADMIN, a.m.t('subject', { services: requested, workspace }), baseHtml(
    a,
    a.m.t('preheader'),
    a.m.t('title'),
    `
    ${detailTable([
      { label: a.chrome('row.workspace'), value: workspace },
      { label: a.chrome('row.requested'), value: requested },
      { label: a.chrome('row.owner'), value: `${owner.name ?? '—'} · ${owner.email}` },
      { label: a.chrome('row.received'), value: received(a.m) },
    ])}
    <p style="margin:0;">${a.m.t('review')}</p>
  `))
}

export async function sendServicesReviewedEmail(owner: { email: string; name: string | null }, workspace: string, services: string[], decision: 'approved' | 'rejected', note?: string | null) {
  const w = await wordsFor('email.owner.servicesReviewed', 'owner', owner.email)
  const what = serviceLabel(w.m, services)
  if (decision === 'approved') {
    await send(w.m, owner.email, w.m.t('approved.subject', { services: what }), baseHtml(
      w,
      w.m.t('approved.preheader', { services: what }),
      w.m.t('approved.title'),
      `
      <p style="margin:0 0 14px;">${greeting(w, owner.name)}</p>
      <p style="margin:0 0 14px;">${w.m.t.markup('approved.body', { services: what, workspace, strong })}</p>
      ${button(CONSOLE_URL, w.chrome('openConsole'))}
    `))
    return
  }
  await send(w.m, owner.email, w.m.t('rejected.subject', { services: what }), baseHtml(
    w,
    w.m.t('rejected.preheader', { services: what }),
    w.m.t('rejected.title'),
    `
    <p style="margin:0 0 14px;">${greeting(w, owner.name)}</p>
    <p style="margin:0 0 14px;">${w.m.t.markup('rejected.body', { services: what, workspace, strong })}</p>
    ${note ? notice(w.chrome.markup('reason', { reason: note, strong }), 'warn') : ''}
    <p style="margin:0;">${w.m.t('rejected.next')}</p>
  `))
}

export type InfraBalanceNotice =
  | { kind: 'low'; daysLeft: number }
  | { kind: 'negative'; pauseOn: Date }
  | { kind: 'paused' }
  | { kind: 'resumed' }

/** The store's servers are paid from its wallet: running low, below zero, paused, or back after a top-up. */
export async function sendInfraBalanceEmail(
  owner: { email: string; name: string | null },
  tenant: { display_name: string; slug: string },
  balance: number,
  dailyInr: number,
  n: InfraBalanceNotice
) {
  const w = await wordsFor('email.owner.infraBalance', 'owner', owner.email)
  const wallet = `https://ecom.jeffistores.in/dashboard/wallet?tenant=${encodeURIComponent(tenant.slug)}`
  const day = (d: Date) => w.m.f.date(d, { day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })
  const store = tenant.display_name
  const days = n.kind === 'low' ? n.daysLeft : 0
  const values = { store, count: days, days: String(days), date: n.kind === 'negative' ? day(n.pauseOn) : '' }
  const subject = w.m.t(`${n.kind}.subject`, values)
  const lead = w.m.t.markup(`${n.kind}.lead`, { ...values, strong })
  const tone = n.kind === 'negative' || n.kind === 'paused' ? 'warn' : 'info'
  const html = baseHtml(
    w,
    subject,
    subject,
    `
    <p style="margin:0 0 14px;">${greeting(w, owner.name)}</p>
    ${notice(lead, tone)}
    ${detailTable([
      { label: w.chrome('row.walletBalance'), value: inr(balance) },
      { label: w.chrome('row.serversPerDay'), value: w.m.t('perDay', { amount: inr(dailyInr) }) },
    ])}
    ${n.kind === 'resumed' ? '' : button(wallet, w.m.t('cta'))}
  `
  )
  await send(w.m, owner.email, subject, html)
}

const escHtml = (s: string) => s.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!)

/** A notice about a domain the owner bought through the platform (registered, failed, renewal, expiry). */
export async function sendDomainEmail(
  owner: { email: string; name: string | null },
  mail: { subject: string; title: string; lines: string[]; rows?: Row[]; cta?: { href: string; label: string }; warn?: string; locale?: Locale }
) {
  // The caller wrote the words: `locale` is the language it wrote them in.
  const w = await wordsFor('email.platform', 'owner', owner.email, mail.locale)
  const html = baseHtml(
    w,
    toText(mail.lines[0] ?? '') || mail.title, // the preview line is text, the lines are HTML
    mail.title,
    `
    <p style="margin:0 0 14px;">${greeting(w, owner.name == null ? null : escHtml(owner.name))}</p>
    ${mail.lines.map(l => `<p style="margin:0 0 14px;">${l}</p>`).join('')}
    ${mail.rows?.length ? detailTable(mail.rows) : ''}
    ${mail.warn ? notice(mail.warn, 'warn') : ''}
    ${mail.cta ? button(mail.cta.href, mail.cta.label) : ''}
  `
  )
  await send(w.m, owner.email, mail.subject, html)
}

/** A notice about the owner's Showcase site (renewal, short wallet, paused). Lines and rows are HTML. */
export const sendShowcaseEmail = sendDomainEmail

/**
 * A new enquiry from the owner's Showcase site. Replying answers the visitor (replyTo, when they left an email), so
 * this mail doesn't invite replies to us. Lines and rows are HTML; the preheader is text.
 */
export async function sendShowcaseLeadEmail(
  owner: { email: string; name: string | null },
  mail: { subject: string; preheader: string; title: string; lines: string[]; rows: Row[]; cta: { href: string; label: string }; replyTo?: string | null; locale?: Locale }
) {
  const w = await wordsFor('email.platform', 'owner', owner.email, mail.locale)
  const html = mailShell({
    brand: PLATFORM_BRAND,
    ...w.m.frame,
    kicker: 'Showcase',
    title: mail.title,
    preheader: mail.preheader,
    footerLines: [SITE_LINE, w.chrome.markup('footerSite', { email: SUPPORT_ADDRESS, link: mailTo(SUPPORT_ADDRESS) })],
    content: `
    <p style="margin:0 0 14px;">${greeting(w, owner.name == null ? null : escHtml(owner.name))}</p>
    ${mail.lines.map(l => `<p style="margin:0 0 14px;">${l}</p>`).join('')}
    ${detailTable(mail.rows)}
    ${button(mail.cta.href, mail.cta.label)}
  `,
  })
  await send(w.m, owner.email, mail.subject, html, undefined, { to: mail.replyTo, hint: false })
}

/** A notice about one of the store's licences (not accepted, expiring, expired). Lines and rows are HTML. */
export const sendComplianceEmail = sendDomainEmail

/** A notice about the workspace's subscription (payment due, halted, trial ending, the switch from the wallet). Lines and rows are HTML. */
export const sendBillingEmail = sendDomainEmail

/**
 * A marketing mail from ecom's own sender (controller Marketing -> Campaigns). `content` is the rendered HTML body;
 * the footer carries the unsubscribe link and the List-Unsubscribe headers allow one-click unsubscribe. Throws when SES
 * refuses, so the campaign records the failure.
 */
export async function sendEcomMarketingEmail(mail: { to: string; subject: string; content: string; preheader?: string; unsubscribeUrl: string; campaignId: string }): Promise<{ messageId?: string }> {
  const html = mailShell({
    brand: PLATFORM_BRAND,
    content: mail.content,
    preheader: mail.preheader,
    footerLines: [SITE_LINE, `<a href="${escHtml(mail.unsubscribeUrl)}" style="color:#666;">Unsubscribe</a> from these emails.`],
  })
  return sendAuditedMail({
    kind: 'ecom_campaign',
    entityType: 'ecom_campaign',
    entityId: mail.campaignId,
    from: PLATFORM_FROM,
    replyTo: PLATFORM_ADDRESS,
    to: mail.to,
    subject: mail.subject,
    html,
    text: toText(html),
    headers: { 'List-Unsubscribe': `<${mail.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  })
}

export interface OnboardingReminderContent {
  locale: Locale
  subject: string
  preheader: string
  title: string
  lines: string[]
  cta: { href: string; label: string }
  unsubscribeUrl: string
  unsubscribeLabel: string
  /** A 1x1 open-tracking image, appended to the body when given. */
  openPixelUrl?: string
}

/** The reminder's HTML, as sent; the Campaigns preview renders it with sample data. */
export async function renderOnboardingReminderEmail(mail: OnboardingReminderContent): Promise<string> {
  const chrome = await getTranslator(mail.locale, 'email.platform')
  const shell = await getTranslator(mail.locale, 'email.shell')
  const pixel = mail.openPixelUrl ? `<img src="${escHtml(mail.openPixelUrl)}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">` : ''
  return mailShell({
    brand: PLATFORM_BRAND,
    lang: mail.locale,
    replyHintText: shell('replyHint'),
    kicker: chrome('kicker'),
    title: mail.title,
    preheader: mail.preheader,
    content: `${mail.lines.map(l => `<p style="margin:0 0 14px;">${l}</p>`).join('')}${button(escHtml(mail.cta.href), mail.cta.label)}${pixel}`,
    footerLines: [
      SITE_LINE,
      chrome.markup('footerReply', { email: SUPPORT_ADDRESS, link: mailTo(SUPPORT_ADDRESS) }),
      `<a href="${escHtml(mail.unsubscribeUrl)}" style="color:#666;">${mail.unsubscribeLabel}</a>`,
    ],
  })
}

/**
 * A "finish setting up" nudge to an owner who stopped onboarding, in their language, from ecom's own sender. `lines` are
 * HTML (the caller escaped them). Marketing in kind, so the footer carries the unsubscribe link and the headers allow
 * one-click unsubscribe. Throws when SES refuses, so the caller can try again on its next run.
 */
export async function sendOnboardingReminderEmail(mail: OnboardingReminderContent & { to: string; ownerId: string }): Promise<{ messageId?: string }> {
  const html = await renderOnboardingReminderEmail(mail)
  return sendAuditedMail({
    kind: 'ecom_onboarding_reminder',
    entityType: 'owner',
    entityId: mail.ownerId,
    from: PLATFORM_FROM,
    replyTo: PLATFORM_ADDRESS,
    to: mail.to,
    subject: mail.subject,
    html,
    text: toText(html),
    locale: mail.locale,
    headers: { 'List-Unsubscribe': `<${mail.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  })
}
