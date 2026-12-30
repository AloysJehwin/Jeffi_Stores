// The saved language of a signed-in person (preferred_locale). Null means they never chose.
import { isLocale, type Locale } from '@jeffi/i18n'
import { query, queryOne } from '@/lib/shared/db'
import { controlPlanePool } from '@/lib/tenant-registry/shared'

export type LocalePrincipal = { type: 'customer' | 'admin' | 'owner' | 'controller'; id: string }

// Business accounts are rows of users, so they are customers here.
const TABLES: Record<LocalePrincipal['type'], string> = {
  customer: 'users',
  admin: 'admins',
  owner: 'owners',
  controller: 'controller_users',
}

export async function getPreferredLocale(principal: LocalePrincipal): Promise<Locale | null> {
  const sql = `SELECT preferred_locale FROM ${TABLES[principal.type]} WHERE id = $1`
  try {
    const row =
      principal.type === 'owner'
        ? (await controlPlanePool().query(sql, [principal.id])).rows[0]
        : await queryOne<{ preferred_locale: string | null }>(sql, [principal.id])
    return isLocale(row?.preferred_locale) ? row.preferred_locale : null
  } catch {
    // A language preference never takes a page down.
    return null
  }
}

/** Only ever for the caller's own row: the id comes from their session. */
export async function setPreferredLocale(principal: LocalePrincipal, locale: Locale | null): Promise<boolean> {
  const sql = `UPDATE ${TABLES[principal.type]} SET preferred_locale = $2 WHERE id = $1`
  try {
    if (principal.type === 'owner') await controlPlanePool().query(sql, [principal.id, locale])
    else await query(sql, [principal.id, locale])
    return true
  } catch (error) {
    console.error('[i18n] could not save the language preference', error)
    return false
  }
}
