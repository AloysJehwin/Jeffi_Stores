import { FROM_CONTACT } from '@controller/lib/store-preview/model'
import { classifyChannel, isPaidChannel } from '@/lib/traffic/channels'
import type { Way } from './model'

// Which way a sign-up came. One person gets one way: the first rule that fits.

export interface SignUpFacts {
  /** Sent by an approved partner. */
  partner: boolean
  /** The preview they took over: where its shop came from, and whether its link went out by email. */
  preview: { source: string | null; mailed: boolean } | null
  /** Before the account existed we had called this number, written to it on WhatsApp, or mailed this address. */
  called: boolean
  whatsapp: boolean
  mailed: boolean
  /** Their first visit (owner_attribution). */
  googleClick: boolean
  utm: { source?: string | null; medium?: string | null; campaign?: string | null } | null
  /** One of our campaigns had their address or number before. */
  campaign: boolean
}

/** Links in our own mails to people who know us (ecom-campaigns/tracking, onboarding-reminders). */
export const OWN_LINKS = ['jeffi_campaign']

export function wayOf(f: SignUpFacts): Way {
  if (f.partner) return 'partners'
  // Somebody who took a preview over came because of it, whatever number they signed up with.
  if (f.preview) return f.preview.mailed ? 'emails' : f.preview.source === FROM_CONTACT ? 'calls' : 'known'
  if (f.called) return 'calls'
  if (f.mailed) return 'emails'
  if (f.whatsapp) return 'whatsapp'
  const utm = { source: f.utm?.source, medium: f.utm?.medium, campaign: f.utm?.campaign }
  if (isPaidChannel(classifyChannel({ ...utm, googleClick: f.googleClick }))) return 'ads'
  if (f.campaign || OWN_LINKS.includes((utm.source ?? '').trim().toLowerCase())) return 'known'
  return 'own'
}
