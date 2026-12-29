import { createClaimToken } from './claim'
import type { OutreachContact } from './types'

/**
 * The link a workflow's message gives the owner to their site's dashboard: for now the claim link (null when there is no
 * site or it is claimed). The one place a sign-in link with their number replaces it.
 */
export async function dashboardLink(contact: Pick<OutreachContact, 'id' | 'phone'>): Promise<string | null> {
  return (await createClaimToken(contact.id))?.url ?? null
}
