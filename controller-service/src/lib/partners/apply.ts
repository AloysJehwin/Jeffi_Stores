import { z } from 'zod'
import { controlPlanePool } from '@/lib/tenant-registry'
import type { Pool } from '@controller/lib/referrals/code'

// A partner application from /partners: validated and trimmed here, stored in partner_applications. One open
// (pending) application per email: sending again updates it instead of adding a second.

export const PARTNER_TYPES = ['ca', 'dealer', 'agency', 'creator', 'other'] as const
export type PartnerType = (typeof PARTNER_TYPES)[number]

const text = (max: number) => z.string().trim().min(1).max(max)

export const ApplicationBody = z.object({
  name: text(120),
  email: z.string().trim().toLowerCase().max(254).email(),
  phone: z
    .string()
    .trim()
    .transform(v => v.replace(/[\s\-().]/g, ''))
    .pipe(z.string().regex(/^\+?\d{10,15}$/)),
  firm: text(160),
  partnerType: z.enum(PARTNER_TYPES),
  city: text(80),
  state: text(80),
  clientCount: z.coerce.number().int().min(0).max(1_000_000),
  website: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform(v => v || null)
    .refine(v => v === null || /^(https?:\/\/)?[^\s/$.?#][^\s]*\.[^\s]{2,}$/i.test(v), 'invalid'),
  message: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform(v => v || null),
  // The honeypot: real visitors never see or fill it.
  hp: z.string().optional(),
})
export type Application = z.infer<typeof ApplicationBody>

export async function saveApplication(a: Application, pool: Pool = controlPlanePool()): Promise<void> {
  await pool.query(
    `INSERT INTO partner_applications (name, email, phone, firm, partner_type, city, state, client_count, website, message)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (email) WHERE status = 'pending' DO UPDATE SET
       name = EXCLUDED.name, phone = EXCLUDED.phone, firm = EXCLUDED.firm, partner_type = EXCLUDED.partner_type, city = EXCLUDED.city,
       state = EXCLUDED.state, client_count = EXCLUDED.client_count, website = EXCLUDED.website, message = EXCLUDED.message, updated_at = now()`,
    [a.name, a.email, a.phone, a.firm, a.partnerType, a.city, a.state, a.clientCount, a.website, a.message]
  )
}

// A small per-pod limit on top of the middleware's per-client /api/ limit: applications are rare, so 5 an hour per IP.
const HITS = new Map<string, number[]>()
const WINDOW_MS = 60 * 60 * 1000
const MAX_HITS = 5

export function applicationRateLimited(ip: string, now: number = Date.now()): boolean {
  const recent = (HITS.get(ip) ?? []).filter(t => now - t < WINDOW_MS)
  if (recent.length >= MAX_HITS) {
    HITS.set(ip, recent)
    return true
  }
  recent.push(now)
  HITS.set(ip, recent)
  if (HITS.size > 5000) for (const [k, v] of HITS) if (!v.some(t => now - t < WINDOW_MS)) HITS.delete(k)
  return false
}

export const resetApplicationLimit = () => HITS.clear()
