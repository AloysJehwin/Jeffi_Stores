import 'server-only'
import { query } from '@/lib/shared/db'
import { hasScope } from '@/lib/auth/scopes'
import { isBic, isIban } from '@/lib/payments/manual-methods/payee-checks'

/** The account customers transfer to: the same bank_* settings that print on invoices. */
export interface BankDetails {
  holder: string
  accountNumber: string
  ifsc: string
  bankName: string
  branch: string
  instructions: string
}

export const BANK_TRANSFER_SWITCH = 'feature_bank_transfer_enabled'
const HOLDER = 'bank_holder_name'
const ACCOUNT = 'bank_account'
const IFSC = 'bank_ifsc'
const NAME = 'bank_name'
const BRANCH = 'bank_branch'
const INSTRUCTIONS = 'bank_transfer_instructions'
const ACCOUNT_KEYS = [HOLDER, ACCOUNT, IFSC, NAME, BRANCH]
const KEYS = [BANK_TRANSFER_SWITCH, ...ACCOUNT_KEYS, INSTRUCTIONS]

export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/
const ACCOUNT_RE = /^[A-Za-z0-9]{6,34}$/

async function stored(): Promise<Map<string, string>> {
  const res = await query<{ key: string; value: string | null }>(`SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`, [KEYS])
  return new Map((res.rows ?? []).map(r => [r.key, r.value ?? '']))
}

/** Null until holder, account number and IFSC are all saved. Read whether or not the method is still on. */
export async function getBankDetails(): Promise<BankDetails | null> {
  const m = await stored()
  const get = (k: string) => (m.get(k) ?? '').trim()
  const details = {
    holder: get(HOLDER),
    accountNumber: get(ACCOUNT),
    ifsc: get(IFSC).toUpperCase(),
    bankName: get(NAME),
    branch: get(BRANCH),
    instructions: get(INSTRUCTIONS),
  }
  return details.holder && details.accountNumber && details.ifsc ? details : null
}

export type BankSettingsRefusal = 'owner' | 'incomplete' | 'ifsc' | 'account'

/**
 * Only the owner (credentials:write) changes where the money goes, whether or not the method is on. While it is on or
 * being turned on, it can't be live without a usable account; switching it off is always allowed.
 * Normalises IFSC and account number in place.
 */
export async function bankSettingsRefusal(updates: Array<{ key: string; value: unknown }>, admin: { role: string; scopes: string[] }): Promise<BankSettingsRefusal | null> {
  const touched = updates.filter(u => KEYS.includes(u.key))
  if (!touched.length) return null
  const now = await stored()
  const next = new Map(now)
  for (const u of touched) {
    let v = String(u.value ?? '').trim()
    if (u.key === IFSC) v = v.toUpperCase()
    if (u.key === ACCOUNT) v = v.replace(/\s+/g, '')
    next.set(u.key, v)
  }
  const accountChanged = ACCOUNT_KEYS.some(k => (now.get(k) ?? '') !== (next.get(k) ?? ''))
  if (accountChanged && !hasScope(admin.role, admin.scopes, 'credentials:write')) return 'owner'
  // Abroad the same two hold an IBAN and a BIC, which papers print in capitals. An IFSC is neither.
  for (const u of touched) {
    const v = String(u.value ?? '').trim()
    if ((u.key === ACCOUNT && isIban(v)) || (u.key === IFSC && isBic(v))) u.value = v.toUpperCase()
  }
  if (next.get(BANK_TRANSFER_SWITCH) !== 'true') return null
  const changed = touched.some(u => (now.get(u.key) ?? '') !== next.get(u.key))
  if (changed) {
    if (!next.get(HOLDER) || !next.get(ACCOUNT) || !next.get(IFSC)) return 'incomplete'
    if (!IFSC_RE.test(next.get(IFSC)!)) return 'ifsc'
    if (!ACCOUNT_RE.test(next.get(ACCOUNT)!)) return 'account'
  }
  for (const u of touched) u.value = next.get(u.key)
  return null
}
