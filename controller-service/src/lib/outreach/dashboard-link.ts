import { ownerSignInPage } from '@controller/lib/ecom/sign-in-link'
import { createClaimToken } from './claim'
import type { OutreachContact } from './types'

/** The sign-in that knows the owner's number and lands on the claim of their site. As good as the claim link: never shown or kept. */
export const claimSignIn = (phone: string, token: string): Promise<string> => ownerSignInPage({ phone, next: `/claim/${token}` })

/** The link a workflow's message gives the owner to their site's dashboard, null when there is no site or it is claimed. */
export async function dashboardLink(contact: Pick<OutreachContact, 'id' | 'phone'>): Promise<string | null> {
  const claim = await createClaimToken(contact.id)
  return claim && claimSignIn(contact.phone, claim.token)
}
