// The tax rates of a store outside India: their rows, what Settings > Taxes may save and what a new list starts from.
// Pure, so the page's client code can use it.
import { z } from 'zod'
import { COUNTRIES } from '@jeffi/i18n'
import { addressFormat, regionOf } from '@/lib/shared/address-formats'
import type { TaxRate } from '@jeffi/gst'

export type StoredTaxRate = TaxRate & { id: string }

const zRate = z
  .object({
    id: z.string().uuid().nullish(),
    name: z.string().trim().min(1, 'nameRequired').max(40, 'nameTooLong'),
    country: z.string().trim().toUpperCase().refine(c => Object.prototype.hasOwnProperty.call(COUNTRIES, c), 'invalidCountry'),
    region: z.string().trim().max(60, 'invalidRegion').nullish(),
    taxClass: z.enum(['standard', 'reduced']).default('standard'),
    // A blank rate arrives as null and is refused: only a typed 0 means none.
    rate: z.number({ error: 'invalidRate' }).min(0, 'invalidRate').max(99.999, 'invalidRate'),
    onTop: z.boolean().default(false),
    onShipping: z.boolean().default(true),
  })
  .superRefine((r, ctx) => {
    if (r.region && !regionOf(addressFormat(r.country), r.region)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['region'], message: 'invalidRegion' })
  })
  .transform(r => {
    const at = r.region ? regionOf(addressFormat(r.country), r.region) : null
    return { ...r, region: at?.code ?? null, regionName: at?.name ?? null, onTop: r.onTop && !!at }
  })

/** Messages are keys under admin.commerce.taxes.errors. */
export const taxesInputSchema = z
  .object({
    charge: z.boolean(),
    pricesIncludeTax: z.boolean(),
    rates: z.array(zRate).max(200),
    /** The rates the page had loaded: any other one was saved by someone else meanwhile. */
    loadedIds: z.array(z.string().uuid()).max(200).default([]),
  })
  .superRefine((input, ctx) => {
    if (input.charge && !input.rates.some(r => r.taxClass === 'standard')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['rates'], message: 'ratesRequired' })
    }
    const seen = new Set<string>()
    input.rates.forEach((r, i) => {
      const key = [r.country, r.region, r.taxClass, r.name.toLowerCase()].join('|')
      if (seen.has(key)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['rates', i, 'name'], message: 'rateRepeats' })
      seen.add(key)
    })
  })

export type TaxesInput = z.infer<typeof taxesInputSchema>

// The usual rates, looked up at the tax offices on 25 Dec 2026. A start for the list, which the owner checks: a reduced
// rate only where the country has one, and nothing for the United States, where every state sets its own.
const USUAL: Record<string, [name: string, standard: number, reduced?: number]> = {
  AU: ['GST', 10],
  CA: ['GST', 5],
  DE: ['VAT', 19, 7],
  ES: ['VAT', 21, 10],
  FR: ['VAT', 20],
  GB: ['VAT', 20, 5],
  IE: ['VAT', 23],
  IT: ['VAT', 22],
  NL: ['VAT', 21, 9],
  NZ: ['GST', 15],
  SG: ['GST', 9],
}

export function usualRates(country: string): TaxRate[] {
  const row = USUAL[country]
  if (!row) return []
  const [name, standard, reduced] = row
  const usual = { name, country, region: null, onTop: false, onShipping: true }
  return [{ ...usual, taxClass: 'standard', rate: standard }, ...(reduced ? [{ ...usual, taxClass: 'reduced' as const, rate: reduced }] : [])]
}
