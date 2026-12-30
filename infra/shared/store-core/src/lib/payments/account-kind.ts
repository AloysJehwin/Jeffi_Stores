import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'

/** Which Razorpay account collects a tenant's payments: central (Jeffi Stores), own, or Route through the central one. */
export type RazorpayAccountKind = 'own' | 'route' | 'central'

/**
 * True for the tenant that owns the central account (tenants.kind='flagship', which a CHECK ties to the NIL id), so its
 * payments are not Route-transferred. No tenant means the platform itself, which is the same account.
 */
export const isCentralAccount = (tenantId: string | null | undefined) => !tenantId || tenantId === FLAGSHIP_TENANT_ID
