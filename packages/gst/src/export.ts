import { TIME_ZONE, zonedToday } from '@jeffi/i18n'

// An Indian store's sale to a buyer abroad is zero-rated (IGST Act s.16): without tax under a letter of undertaking, else
// with IGST, which the store claims back. Always inter-state (s.7(5)), so never CGST and SGST.

/** orders.export_type. 'lut': without payment of tax, under a letter of undertaking. 'igst': with payment of IGST. */
export type ExportType = 'lut' | 'igst'

export const isExportType = (v: unknown): v is ExportType => v === 'lut' || v === 'igst'

/** What such an invoice says, in the words of rule 46 of the CGST Rules, in every language. */
export const EXPORT_ENDORSEMENT: Record<ExportType, string> = {
  lut: 'SUPPLY MEANT FOR EXPORT UNDER BOND OR LETTER OF UNDERTAKING WITHOUT PAYMENT OF INTEGRATED TAX',
  igst: 'SUPPLY MEANT FOR EXPORT ON PAYMENT OF INTEGRATED TAX',
}

/** The state code of every country abroad, and the PIN the e-invoice portal takes for an address there. */
export const EXPORT_STATE_CODE = '96'
export const EXPORT_PLACE_OF_SUPPLY = `${EXPORT_STATE_CODE} Other Countries`
export const EXPORT_PIN = 999999

/** A port on the customs' list has six letters and digits: 'INMAA4'. */
export const isPortCode = (code: string): boolean => /^[A-Z0-9]{6}$/.test(code)

/** The financial year of a day (YYYY-MM-DD) as a letter names it: '2026-27', 1 April to 31 March. */
export function lutYearOf(day: string): string {
  const [year, month] = day.split('-').map(Number)
  const start = month >= 4 ? year : year - 1
  return `${start}-${String(start + 1).slice(-2)}`
}

/** The day in India (YYYY-MM-DD): the day an invoice is dated and a letter's year is read. */
export const indiaDay = (now = new Date()): string => zonedToday(TIME_ZONE, now)

/** The years a letter can be entered for: the last one, this one and the next. */
export const lutYearsAround = (day: string): string[] => [-1, 0, 1].map(n => lutYearOf(`${Number(day.slice(0, 4)) + n}${day.slice(4)}`))

/** The store's letter of undertaking, as its settings hold it. */
export interface LetterOfUndertaking {
  number?: string | null
  /** The financial year it was given for: '2026-27'. */
  year?: string | null
}

/** A letter holds for the whole financial year it was given for and no longer (circular 8/8/2017-GST). */
export const lutHolds = (lut: LetterOfUndertaking | null | undefined, day: string): boolean =>
  !!lut?.number?.trim() && lut.year?.trim() === lutYearOf(day)

/** Its last day was before `day`: the store has to give a new one. */
export const lutRanOut = (lut: LetterOfUndertaking | null | undefined, day: string): boolean =>
  /^\d{4}-\d{2}$/.test(lut?.year?.trim() ?? '') && lut!.year!.trim() < lutYearOf(day)

/** The rate a line of an export bears, `rate` being the product's own. Its tax stands in the price as at home, all of it
 *  IGST: calculateGST(price, exportRate(type, rate), true). */
export const exportRate = (type: ExportType, rate: number): number => (type === 'lut' ? 0 : rate)
