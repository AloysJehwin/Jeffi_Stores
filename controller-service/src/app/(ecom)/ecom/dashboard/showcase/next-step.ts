import type { ShowcaseConsoleState } from '@controller/lib/showcase/state'
import { hostingView, needsKeepOnline } from '@controller/lib/showcase/hosting'

// The one thing a site's page (and its row in the list) asks of the owner now. Words: controller.ecom.showcase.next.<kind>.

export type NextKind = 'finish' | 'publish' | 'pay' | 'finishPay' | 'renew' | 'resume' | 'move' | 'keep' | 'share'

export function nextStep(s: ShowcaseConsoleState): NextKind {
  // Publishing is always free: a site whose free days are used up comes back lapsed, and Keep takes over.
  if (s.status === 'draft') return s.hasPage ? 'publish' : 'finish'
  if (needsKeepOnline(s)) return 'keep'
  if (s.status === 'paused') return 'resume'
  const kind = hostingView(s).kind
  if (kind === 'approve') return 'finishPay'
  if (kind === 'trial') return 'pay'
  if (kind === 'ending') return 'renew'
  if (kind === 'legacy') return 'move'
  return 'share'
}

/** A step that puts the site on the monthly payment: its price stands beside the button. */
export const stepPays = (k: NextKind) => k === 'pay' || k === 'finishPay' || k === 'renew'
