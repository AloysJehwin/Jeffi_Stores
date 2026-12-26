// Where a shopper who pays outside the checkout sends the money, as the pay page lists it (ManualPayClient,
// BankTransferClient): the order mail carries it for whoever closed that page.
import 'server-only'
import { ibanIn, shownAccount } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { METHOD_FIELDS, payeeLabelKey, type PublicManualMethod } from '@/lib/payments/manual-methods/catalog'
import type { Mail } from './recipient'
import { escapeHtml } from './shared'

type Row = [label: string, value: string | undefined]

/** `method`: the manual method the order pays with; null for a transfer to the store's own bank account. Empty when the
 *  owner typed nothing a mail can show: a QR code stands on the order's page. */
export async function payToBox(order: { order_number?: string | null; total_amount?: unknown }, method: PublicManualMethod | null, m: Mail): Promise<string> {
  const t = await getTranslator(m.locale, 'checkout')
  const bank = method ? null : await import('@/lib/payments/bank-transfer/settings').then(s => s.getBankDetails())
  // i18n-keys: checkout.manualPay.fields.*
  const payee: Row[] = method
    ? METHOD_FIELDS[method.type].map((f): Row => {
        const iban = f === 'account' ? ibanIn(method.payee[f]) : null
        return [t(`manualPay.fields.${payeeLabelKey(method.type, f)}`), iban ? shownAccount(iban) : method.payee[f]]
      })
    : [
        [t('bankTransfer.holder'), bank?.holder],
        [t('bankTransfer.accountNumber'), bank?.accountNumber],
        ['IFSC', bank?.ifsc],
        [t('bankTransfer.bankName'), bank?.bankName],
        [t('bankTransfer.branch'), bank?.branch],
      ]
  const link = method?.link
  const instructions = (method ?? bank)?.instructions
  if (!link && !instructions && !payee.some(([, value]) => value)) return ''
  const rows: Row[] = [
    ...payee,
    [t(method ? 'manualPay.amountLabel' : 'bankTransfer.amountLabel'), m.f.money(Number(order.total_amount || 0))],
    [t('bankTransfer.remarkLabel'), order.order_number ?? undefined],
  ]
  return `
      <div class="card">
        <h3 style="margin-top: 0;">${method ? t('manualPay.title', { method: escapeHtml(method.name) }) : t('bankTransfer.title')}</h3>
        <table class="rows"><tbody>
          ${rows.map(([label, value]) => (value ? `<tr><td>${label}</td><td><strong>${escapeHtml(value)}</strong></td></tr>` : '')).join('')}
        </tbody></table>
        ${instructions ? `<p>${escapeHtml(instructions).replace(/\n/g, '<br>')}</p>` : ''}
        ${link ? `<p><a href="${escapeHtml(link)}">${t('manualPay.openLink')}</a></p>` : ''}
      </div>`
}
