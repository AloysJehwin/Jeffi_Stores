import { randomInt } from 'node:crypto'
import { controlPlanePool } from '@/lib/tenant-registry'

// An owner's shareable referral code, made the first time it is needed: "r" and seven letters or digits without
// the look-alikes (0 o 1 l i), lowercase. Owner codes resolve before store and Showcase slugs (resolve.ts).

export interface Pool {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

export function newReferralCode(): string {
  let s = 'r'
  for (let i = 0; i < 7; i++) s += ALPHABET[randomInt(ALPHABET.length)]
  return s
}

export async function ensureOwnerCode(ownerId: string, pool: Pool = controlPlanePool()): Promise<string> {
  const find = async () => (await pool.query(`SELECT code FROM owner_referral_codes WHERE owner_id = $1`, [ownerId])).rows[0]?.code as string | undefined
  const have = await find()
  if (have) return have
  for (let i = 0; i < 6; i++) {
    try {
      const r = await pool.query(`INSERT INTO owner_referral_codes (owner_id, code) VALUES ($1, $2) ON CONFLICT (owner_id) DO NOTHING RETURNING code`, [ownerId, newReferralCode()])
      if (r.rows[0]?.code) return r.rows[0].code
      const raced = await find()
      if (raced) return raced
    } catch (e: any) {
      if (e?.code !== '23505') throw e // 23505: that code is taken, try another
    }
  }
  throw new Error('No free referral code')
}
