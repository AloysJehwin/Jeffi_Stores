import type { OutreachContact } from '../types'

// The pieces of the owner module that need no database, so the tool catalog can name them without loading it.

export const OWNER_LINK_PAGES = ['dashboard', 'setup', 'kyb', 'wallet', 'plans', 'whatsapp', 'domains', 'support'] as const
export type OwnerLinkPage = (typeof OWNER_LINK_PAGES)[number]

/** The owner and store an owner contact stands for; null for any other contact. */
export function ownerRefOf(c: Pick<OutreachContact, 'kind' | 'owner_id' | 'tenant_id'>): { ownerId: string; tenantId: string } | null {
  return c.kind === 'owner' && c.owner_id && c.tenant_id ? { ownerId: c.owner_id, tenantId: c.tenant_id } : null
}
