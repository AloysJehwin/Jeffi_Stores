import { vi } from 'vitest'
import { defaultsForCountry, type StoreRegion } from '@jeffi/i18n'

/** A store in the USA that adds 7.25% to its prices. */
export const TAXED_US: StoreRegion = { country: 'US', isIndia: false, ...defaultsForCountry('US'), taxRegime: 'simple', pricesIncludeTax: false }

/** Answers what the tax step reads, for a paper with one line of 100; `rest` answers the other queries. */
export const taxReads = (rest: (sql: string, params?: any[]) => unknown = () => undefined) =>
  vi.fn(async (sql: string, params?: any[]): Promise<{ rows: any[] }> => {
    if (sql.includes('FROM tax_rates')) return { rows: [{ name: 'Sales tax', country: 'US', tax_class: 'standard', rate: '7.25' }] }
    if (sql.includes('p.tax_class')) return { rows: [{ id: 'line-1', total_price: 100, amount: 100, tax_class: 'standard' }] }
    if (sql.includes('tax_lines') && sql.startsWith('SELECT')) return { rows: [{ subtotal: 100, total_amount: 100, currency: 'USD' }] }
    return ((await rest(sql, params)) as any) ?? { rows: [] }
  })

/** The totals written onto a paper after its lines, the last one first. */
export const taxedTotal = (query: { mock: { calls: any[][] } }, table: string) => {
  const call = query.mock.calls.filter(c => String(c[0]).startsWith(`UPDATE ${table} SET`) && String(c[0]).includes('tax_lines = $')).at(-1)
  return call && { id: call[1][0], total: call[1][table === 'orders' ? 3 : 1] }
}
