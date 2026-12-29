import { SETTLEMENT_SYNONYMS, fileRef, mappingErrors, normalizeSettlementRows, groupPayouts, type SettlementField, type SettlementMapping } from '../settlements'
import { suggestColumns, type SheetData } from '../sheet'

// JioMart's payout file ("disbursement" report): no call gives payouts on any Reliance route, and its columns
// are not published. The owner maps the columns once (kept like the others' settlement mappings) and the rows
// go into payments and Finance the way Flipkart's, Myntra's and AJIO's settlements do (the shared settlements import).

export const JIOMART_SETTLEMENT_SYNONYMS: Record<SettlementField, string[]> = SETTLEMENT_SYNONYMS.jiomart!

export function suggestJiomartPayoutColumns(headers: string[]): SettlementMapping {
  return suggestColumns(headers, JIOMART_SETTLEMENT_SYNONYMS)
}

/** Settlement lines of one payout file, and the payouts they add up to (to the paisa). */
export function jiomartPayoutLines(sheet: SheetData, mapping: SettlementMapping, file: Buffer) {
  const problems = mappingErrors(mapping, sheet.headers)
  if (problems.length) return { lines: [], payouts: [], errors: problems.map(message => ({ row: 0, message })) }
  const { lines, errors } = normalizeSettlementRows(sheet, mapping, fileRef(file))
  return { lines, payouts: groupPayouts(lines), errors }
}
