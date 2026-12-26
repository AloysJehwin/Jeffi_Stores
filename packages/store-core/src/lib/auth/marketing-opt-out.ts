import { isEuropeanStore } from '@/lib/legals/europe'

// A store in Europe mails marketing only after a yes (§ 7 UWG), so a new account there starts opted out. For other
// stores both fragments are empty and their INSERT INTO users stays exactly as it was.
export function optOutFragments(country?: string | null): { column: string; value: string } {
  return isEuropeanStore(country) ? { column: ', marketing_opt_out', value: ', true' } : { column: '', value: '' }
}
