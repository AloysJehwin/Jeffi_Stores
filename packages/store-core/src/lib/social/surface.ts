// Client-safe: who the Social posts console works for. 'store' = a store admin (products), 'ecom' = the controller
// posting for ecom.jeffistores.in (its plans, apps and services).

export interface EcomService {
  /** 'plan:<slug>', 'app:<slug>' or 'service:<key>'. */
  id: string
  kind: 'plan' | 'app' | 'service'
  name: string
  blurb: string
  /** The ecom.jeffistores.in page to link. */
  url: string
  group?: string
}

export type SocialSurface = { kind: 'store' } | { kind: 'ecom'; services: EcomService[] }

/** The controller page (on controller.<root>) that posts for ecom. */
export const ECOM_SOCIAL_PATH = '/marketing/social'

/** The service a subject id names, or the next one in rotation ('' = all, or a kind). */
export function pickService(services: EcomService[], id: string | null | undefined, index: number): EcomService | null {
  const exact = id ? services.find(s => s.id === id) : undefined
  if (exact) return exact
  const pool = id ? services.filter(s => s.kind === id) : services
  return pool.length ? pool[index % pool.length] : null
}
