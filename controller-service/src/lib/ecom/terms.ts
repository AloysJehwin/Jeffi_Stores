import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { POLICY_VERSION } from '@/lib/legals/policies'

/** True when this sign-in would make a new account and the box isn't ticked. Only for an email already proven: it tells whether one exists. */
export async function needsTerms(email: string, accepted: unknown): Promise<boolean> {
  if (accepted === true) return false
  const r = await controlPlanePool().query(`SELECT 1 FROM owners WHERE lower(email) = lower($1) LIMIT 1`, [email])
  return r.rows.length === 0
}

/** Keeps when the box was ticked and for which version. A failed write is logged and doesn't stop the sign-in. */
export async function saveTerms(ownerId: string, accepted: unknown): Promise<void> {
  if (accepted !== true) return
  await controlPlanePool()
    .query(
      `UPDATE owners SET terms_accepted_version = $2, terms_accepted_at = now(), updated_at = now()
        WHERE id = $1 AND terms_accepted_version IS DISTINCT FROM $2::varchar`,
      [ownerId, POLICY_VERSION]
    )
    .catch(e => console.error('[ecom] terms not saved:', e?.message))
}
