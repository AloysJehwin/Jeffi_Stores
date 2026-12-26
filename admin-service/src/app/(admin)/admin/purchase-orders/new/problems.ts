import type { useTranslations } from 'next-intl'

// What keeps a purchase order from being saved, by the item's number on the page and its field.

type T = ReturnType<typeof useTranslations>
type Line = { product_id: string; product_name: string; quantity: string; line_total_incl_gst: string }

const itemProblem = (t: T, number: number, issue: string) => t('lineItems.issues.itemProblem', { number, issue })
const untouched = (l: Line) => !l.product_id && !l.product_name

/** The first problem among the page's lines, null when they can go. Untouched ones are left out of the order. */
export function linesProblem(lines: Line[], t: T): string | null {
  if (lines.every(untouched)) return t('lineItems.issues.addOne')
  for (const [i, l] of lines.entries()) {
    if (untouched(l)) continue
    if (!l.product_id) return itemProblem(t, i + 1, t('purchaseOrders.form.pickAgain'))
    if (!(parseFloat(l.quantity) > 0)) return itemProblem(t, i + 1, t('lineItems.issues.quantity'))
    // Left empty it would be bought for 0, and the receipt would halve the product's cost.
    if (Number.isNaN(parseFloat(l.line_total_incl_gst))) return itemProblem(t, i + 1, t('purchaseOrders.form.lineTotalRequired'))
  }
  return null
}

const LABEL_KEYS: Record<string, string> = {
  quantity: 'lineItems.fields.quantity',
  tax_rate: 'purchaseOrders.detail.taxPct',
  purchase_unit: 'purchaseOrders.form.purchaseUnit',
  purchase_unit_factor: 'purchaseOrders.form.purchaseUnit',
  line_total_incl_gst: 'purchaseOrders.abroad.lineTotal',
  unit_cost: 'purchaseOrders.abroad.lineTotal',
  supplier_sku: 'suppliers.catalogue.fields.supplierSku',
}

/** The server's refusal in words, null when it names no field. `numbers`: the sent lines' numbers on the page. */
export function refusal(fields: Record<string, string> | undefined, numbers: number[], t: T): string | null {
  const said = Object.entries(fields ?? {}).map(([key, error]) => {
    if (key === 'supplier_id') return t('purchaseOrders.form.supplierRequired')
    if (key === 'items') return t('lineItems.issues.addOne')
    const [, index, field] = /^items\.(\d+)(?:\.(\w+))?$/.exec(key) ?? []
    if (!index) return `${key}: ${error}`
    const number = numbers[Number(index)] ?? Number(index) + 1
    if (!field) return itemProblem(t, number, error)
    if (/^(product|variant|sub_variant)_id$/.test(field)) return itemProblem(t, number, t('purchaseOrders.form.pickAgain'))
    const label = LABEL_KEYS[field]
    return t('lineItems.issues.fieldError', { number, field: label ? t(label) : field, error }) // i18n-keys: admin.commerce.lineItems.fields.*
  })
  return said.length ? [...new Set(said)].join('; ') : null
}
