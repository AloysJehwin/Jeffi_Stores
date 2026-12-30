'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { ap } from '@/lib/shared/admin-path'
import { ECOM_SOCIAL_PATH, type SocialSurface } from '@/lib/social/surface'

// Which console the shared Social posts tabs are in: a store admin's (the default) or the controller's for ecom.
const Ctx = createContext<SocialSurface>({ kind: 'store' })

export function SocialSurfaceProvider({ surface, children }: { surface: SocialSurface; children: ReactNode }) {
  return <Ctx.Provider value={surface}>{children}</Ctx.Provider>
}

export const useSocialSurface = () => useContext(Ctx)

/** The console's page path, for tab links. */
export const socialPagePath = (s: SocialSurface) => (s.kind === 'ecom' ? ECOM_SOCIAL_PATH : ap('/admin/social-posts'))

/** The Meta Ads console a Promoted badge links to. */
export const metaAdsPagePath = (s: SocialSurface) => (s.kind === 'ecom' ? '/marketing/meta-ads' : ap('/admin/meta-ads'))

/** The Google Ads console a YouTube post is promoted from (Demand Gen video ad). */
export const googleAdsPagePath = (s: SocialSurface) => (s.kind === 'ecom' ? '/marketing/google-ads' : ap('/admin/google-ads'))
