import type { SiteMode, StudioSummary } from './SiteStudio'

// When the wizard's Your site step is done, in one place (Continue, Review's list, the quiet way out). A theme or the AI's
// design is paid for in the step and made at once; our standard design is free. The submit route checks the same on the
// server (lib/site-studio/design-payment.ts designUnpaid).

/** What keeps the step from done: no design chosen, a design to pay for, the studio not read yet, or (built once the
 *  plan is paid, as before) an AI brief still too short. */
export type SiteGap = 'choose' | 'pay' | 'wait' | 'brief'

export function siteGap(mode: SiteMode | null, s: StudioSummary): SiteGap | null {
  if (mode === 'self') return null
  if (!mode) return 'choose'
  if (s.ready || s.building || s.pay === 'paid' || (mode === 'theme' && s.pay === 'theme')) return null
  if (s.free === null) return 'wait'
  if (s.pay) return 'pay'
  // Not payable here (promised free before payment moved here, begun before it, or abroad while online payment there
  // is off): made once the plan is paid.
  return mode === 'ai' && s.description.trim().length < 10 ? 'brief' : null
}

/** The chosen design is paid for (a theme's payment counts only for a theme). */
export const designPaidFor = (mode: SiteMode | null, s: StudioSummary) => (mode === 'ai' && s.pay === 'paid') || (mode === 'theme' && paidSomething(s))

/** A design was paid for in Your site, whichever is chosen now. */
export const paidSomething = (s: StudioSummary) => s.pay === 'paid' || s.pay === 'theme'
