import { getIntegrationCredential, saveIntegrationCredential, deleteIntegrationCredential } from '../tenant-registry'
import { decryptToken, encryptToken } from '../crypto/token-cipher'
import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'

// Central providers: the platform's own Razorpay and Delhivery accounts, set in the controller. Jeffi Stores
// collects and ships on them; stores on Route or on the platform Delhivery account use them too. Saved under the
// flagship id as 'central_<provider>'; the env keys are the fallback until the controller saves one.

export interface CentralRazorpay {
  key_id: string
  key_secret: string
  webhook_secret?: string
}

export interface CentralDelhivery {
  token: string
}

type Shapes = { razorpay: CentralRazorpay; delhivery: CentralDelhivery }
export type CentralProvider = keyof Shapes
export type CentralSource = 'saved' | 'env' | 'none'

const TTL_MS = 60_000
const cache = new Map<CentralProvider, { at: number; value: any; source: CentralSource }>()
const providerKey = (p: CentralProvider) => `central_${p}`

function fromEnv<P extends CentralProvider>(p: P): Shapes[P] | null {
  if (p === 'razorpay') {
    const key_id = process.env.RAZORPAY_KEY_ID || ''
    const key_secret = process.env.RAZORPAY_KEY_SECRET || ''
    if (!key_id || !key_secret) return null
    return { key_id, key_secret, webhook_secret: process.env.RAZORPAY_WEBHOOK_SECRET || undefined } as Shapes[P]
  }
  const token = process.env.DELHIVERY_API_KEY || process.env.DELHIVERY_TOKEN || ''
  return token ? ({ token } as Shapes[P]) : null
}

function valid<P extends CentralProvider>(p: P, v: any): v is Shapes[P] {
  return p === 'razorpay' ? !!v?.key_id && !!v?.key_secret : !!v?.token
}

/** The central account for a provider and where it came from; null when neither the controller nor env has one. */
export async function centralAccount<P extends CentralProvider>(
  p: P
): Promise<{ value: Shapes[P] | null; source: CentralSource }> {
  const hit = cache.get(p)
  if (hit && Date.now() - hit.at < TTL_MS) return { value: hit.value, source: hit.source }
  const row = await getIntegrationCredential(FLAGSHIP_TENANT_ID, providerKey(p))
  let value: Shapes[P] | null = null
  let source: CentralSource = 'none'
  if (row && row.status === 'connected') {
    const parsed = JSON.parse(decryptToken(row.config_enc))
    if (valid(p, parsed)) {
      value = parsed
      source = 'saved'
    }
  }
  if (!value) {
    value = fromEnv(p)
    source = value ? 'env' : 'none'
  }
  cache.set(p, { at: Date.now(), value, source })
  return { value, source }
}

export async function centralRazorpay(): Promise<CentralRazorpay | null> {
  return (await centralAccount('razorpay')).value
}

export async function centralDelhivery(): Promise<CentralDelhivery | null> {
  return (await centralAccount('delhivery')).value
}

export async function saveCentralAccount<P extends CentralProvider>(p: P, value: Shapes[P], meta: Record<string, any> = {}) {
  if (!valid(p, value)) throw new Error(`central ${p}: missing required fields`)
  await saveIntegrationCredential({
    tenantId: FLAGSHIP_TENANT_ID,
    provider: providerKey(p),
    configEnc: encryptToken(JSON.stringify(value)),
    meta,
  })
  cache.delete(p)
}

export async function clearCentralAccount(p: CentralProvider) {
  await deleteIntegrationCredential(FLAGSHIP_TENANT_ID, providerKey(p))
  cache.delete(p)
}
