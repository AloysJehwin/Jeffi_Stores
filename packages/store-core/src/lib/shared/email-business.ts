import { sendByTemplate } from '@/lib/shared/send-by-template'
import {
  currentAdminBaseUrlAsync,
  businessBaseUrlAsync,
} from '@/lib/catalog/brand'
import { getAdminNotificationEmails } from '@/lib/email/shared'
import { mailFor, staffByLocale } from '@/lib/email/recipient'

// The template goes out in the recipient's language, and so do the words built here.
const buyer = (email: string) => mailFor('email.business', { kind: 'customer', email })

const businessUrl = () => businessBaseUrlAsync()

function fmtAmount(n: number): string {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export async function sendRfqSubmittedEmail(toEmail: string, name: string, rfqNumber: string, rfqId?: string) {
  const rfqPath = rfqId ? `/${encodeURIComponent(rfqId)}` : ''
  const [portal, adminBase, adminTo] = await Promise.all([
    businessUrl(),
    currentAdminBaseUrlAsync(),
    getAdminNotificationEmails(),
  ])
  const adminGroups = await staffByLocale(adminTo)
  await Promise.allSettled([
    buyer(toEmail).then(m =>
      sendByTemplate({
        channel: 'email',
        slug: 'b2b/rfq-submitted',
        to: toEmail,
        variables: { customer_name: name, rfq_number: rfqNumber, rfq_url: `${portal}/quotes${rfqPath}` },
        locale: m.locale,
      })
    ),
    // One send per language of the admin list.
    ...adminGroups.map(group =>
      sendByTemplate({
        channel: 'email',
        slug: 'b2b/rfq-submitted-admin',
        to: group.to,
        variables: {
          customer_name: name,
          customer_email: toEmail,
          rfq_number: rfqNumber,
          rfq_url: `${adminBase}/business/rfqs${rfqPath}`,
        },
        locale: group.lang.locale,
      })
    ),
  ])
}

export async function sendRfqConvertedToQuotationEmail(
  toEmail: string,
  name: string,
  rfqNumber: string,
  quoteNumber: string,
  totalAmount: number,
  viewUrl: string
) {
  const { locale } = await buyer(toEmail)
  return sendByTemplate({
    channel: 'email',
    locale,
    slug: 'b2b/quotation-ready',
    to: toEmail,
    variables: {
      customer_name: name,
      rfq_number: rfqNumber,
      quotation_number: quoteNumber,
      total: fmtAmount(totalAmount),
      quotation_url: viewUrl,
    },
  })
}

export async function sendBusinessAccountApprovedEmail(toEmail: string, name: string, companyName: string) {
  const signinUrl = `${await businessUrl()}/signin`
  const { locale } = await buyer(toEmail)
  return sendByTemplate({
    channel: 'email',
    locale,
    slug: 'b2b/account-approved',
    to: toEmail,
    variables: { customer_name: name, company_name: companyName, signin_url: signinUrl },
  })
}

export async function sendBusinessAccountRejectedEmail(
  toEmail: string,
  name: string,
  companyName: string,
  rejectionNote?: string | null
) {
  const m = await buyer(toEmail)
  return sendByTemplate({
    channel: 'email',
    locale: m.locale,
    slug: 'b2b/account-rejected',
    to: toEmail,
    variables: {
      customer_name: name,
      company_name: companyName,
      reason: rejectionNote ? m.t('reason', { note: rejectionNote }) : '',
    },
  })
}

export async function sendBusinessInvoiceGeneratedEmail(
  toEmail: string,
  name: string,
  invoiceNumber: string,
  orderNumber: string,
  totalAmount: number,
  invoiceViewUrl: string
) {
  const { locale } = await buyer(toEmail)
  return sendByTemplate({
    channel: 'email',
    locale,
    slug: 'b2b/invoice-generated',
    to: toEmail,
    variables: {
      customer_name: name,
      invoice_number: invoiceNumber,
      order_number: orderNumber,
      total: fmtAmount(totalAmount),
      invoice_url: invoiceViewUrl,
    },
  })
}

export async function sendBusinessOrderStatusEmail(
  toEmail: string,
  name: string,
  orderNumber: string,
  status: string,
  invoiceViewUrl?: string
) {
  const m = await buyer(toEmail)
  // i18n-keys: email.business.status.*
  const label = ['processing', 'shipped', 'delivered', 'granted', 'cancelled'].includes(status) ? m.t(`status.${status}`) : status
  const vaultUrl = status === 'granted' ? await import('@/lib/vault/links').then(links => links.vaultLibraryUrl()) : null
  const extraCta = vaultUrl
    ? m.t('openVault', { url: vaultUrl })
    : invoiceViewUrl
      ? m.t('viewInvoice', { url: invoiceViewUrl })
      : ''
  return sendByTemplate({
    channel: 'email',
    locale: m.locale,
    slug: 'b2b/order-status',
    to: toEmail,
    variables: {
      customer_name: name,
      order_number: orderNumber,
      status_label: label,
      extra_cta: extraCta,
    },
  })
}
