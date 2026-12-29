import { describe, it, expect } from 'vitest'
import { sanitizeOptions, storedOptions, type ExportFilter } from '@/lib/export/types'

// A saved export choice ("Last used", a named preset) keeps what each multi filter offered then: a revenue source or a
// table that is new since comes ticked, as it would under "Defaults".
const schema = (sources: string[], tables: string[]) => ({
  columns: [{ key: 'invoice_number', label: 'Invoice No' }],
  filters: [
    { key: 'sources', label: 'Revenue sources', kind: 'multi', options: sources.map(v => ({ value: v, label: v })) },
    { key: 'tables', label: 'Tables', kind: 'multi', options: tables.map(v => ({ value: v, label: v })) },
    { key: 'nil', label: 'Nil rated', kind: 'toggle' },
  ] as ExportFilter[],
  scopes: ['filtered' as const],
  formats: ['xlsx' as const],
})

describe('a saved export choice', () => {
  it('ticks a source and a table that are new since it was saved', () => {
    const nov = schema(['offline', 'cash_sale'], ['b2b', 'hsn'])
    const saved = storedOptions(nov.filters, sanitizeOptions(nov, null))
    const dec = schema(['online', 'business', 'offline', 'cash_sale'], ['b2b', 'hsn', 'refunds'])
    const { filters } = sanitizeOptions(dec, JSON.parse(JSON.stringify(saved)))
    expect([...(filters.sources as string[])].sort()).toEqual(['business', 'cash_sale', 'offline', 'online'])
    expect([...(filters.tables as string[])].sort()).toEqual(['b2b', 'hsn', 'refunds'])
  })

  it('keeps unticked what was unticked, and leaves the stored list out of the export itself', () => {
    const nov = schema(['offline', 'cash_sale'], ['b2b'])
    const saved = storedOptions(nov.filters, { ...sanitizeOptions(nov, null), filters: { sources: ['offline'], tables: ['b2b'], nil: false } })
    const restored = sanitizeOptions(schema(['online', 'offline', 'cash_sale'], ['b2b']), saved)
    expect(restored.filters.sources).toEqual(['offline', 'online'])
    expect(restored).not.toHaveProperty('offered')
  })

  it('reads a choice saved before, without that list, as it always did', () => {
    const dec = schema(['online', 'offline', 'cash_sale'], ['b2b'])
    const old = { ...sanitizeOptions(dec, null), filters: { sources: ['offline', 'cash_sale'], tables: ['b2b'], nil: false } }
    expect(sanitizeOptions(dec, old).filters.sources).toEqual(['offline', 'cash_sale'])
  })
})
