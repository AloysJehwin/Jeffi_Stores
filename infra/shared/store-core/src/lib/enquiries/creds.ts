import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import { encryptToken } from '@/lib/crypto/token-cipher'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { tenantConfigFor } from '@/lib/integrations/resolve'
import { deleteIntegrationCredential, saveIntegrationCredential } from '@/lib/tenant-registry'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { sourceName, type EnquirySource } from './sources'

// The store's own access to a source: its key at IndiaMART or TradeIndia, and the long random part of the address IndiaMART
// and JustDial call. Kept encrypted like the marketplaces' keys; the flagship's under the platform tenant.

export interface EnquiryCreds {
  fields: Record<string, string>
  token?: string
  /** The address before the last change goes on working until then. */
  oldToken?: string
  oldUntil?: string
}

export const ENQUIRY_PROVIDER: Record<EnquirySource, string> = { indiamart: 'indiamart_leads', tradeindia: 'tradeindia_leads', justdial: 'justdial_leads' }

const tenant = async (tenantId?: string) => tenantId ?? (await resolveTenantId()) ?? PLATFORM_TENANT_ID

export async function enquiryCreds(source: EnquirySource, tenantId?: string): Promise<EnquiryCreds | null> {
  const cfg = await tenantConfigFor(await tenant(tenantId), ENQUIRY_PROVIDER[source])
  return cfg && { fields: { ...cfg.fields }, token: cfg.token, oldToken: cfg.oldToken, oldUntil: cfg.oldUntil }
}

export async function saveEnquiryCreds(source: EnquirySource, creds: EnquiryCreds): Promise<void> {
  await saveIntegrationCredential({
    tenantId: await tenant(),
    provider: ENQUIRY_PROVIDER[source],
    label: sourceName(source),
    configEnc: encryptToken(JSON.stringify(creds)),
    meta: { has_key: Object.values(creds.fields).some(Boolean), has_address: !!creds.token },
  })
}

export async function deleteEnquiryCreds(source: EnquirySource): Promise<void> {
  await deleteIntegrationCredential(await tenant(), ENQUIRY_PROVIDER[source])
}

export const newToken = () => randomBytes(32).toString('base64url')

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest()
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b))

/** The secret in the address is the store's, or the one before it while that one still counts. */
export function addressValid(presented: string, creds: EnquiryCreds | null, now = Date.now()): boolean {
  const current = same(presented, creds?.token ?? '')
  const old = same(presented, creds?.oldToken ?? '')
  return !!presented && ((!!creds?.token && current) || (!!creds?.oldToken && old && Date.parse(creds.oldUntil ?? '') > now))
}
