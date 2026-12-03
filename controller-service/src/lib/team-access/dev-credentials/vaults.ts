import { createSecretsClient, isSecretError, keyVaultUrl } from '@/lib/secrets/index.mjs'
import { TeamError } from '../errors'

// Both stores, whatever this process's SECRETS_BACKEND is: reads try Secrets Manager then Key Vault, writes go to
// both. Errors and logs carry secret ids only, never values.

const BACKENDS = ['aws', 'keyvault'] as const
type Backend = (typeof BACKENDS)[number]
export const STORE_LABEL: Record<Backend, string> = { aws: 'AWS Secrets Manager', keyvault: 'Azure Key Vault' }

const client = (backend: Backend) => createSecretsClient({ backend, region: process.env.AWS_REGION || 'us-east-1' })
const code = (e: unknown) => (isSecretError(e) ? e.code : 'Backend')

export function keyVaultConfigured(): boolean {
  try {
    return !!keyVaultUrl()
  } catch {
    return false
  }
}

/** The secret from whichever store has it; null when neither does. Throws when neither could be asked. */
export async function readSecret(id: string): Promise<string | null> {
  let failure: string | null = null
  for (const backend of BACKENDS) {
    if (backend === 'keyvault' && !keyVaultConfigured()) continue
    try {
      return await client(backend).get(id)
    } catch (e) {
      if (isSecretError(e, 'NotFound') || isSecretError(e, 'Deleted')) continue
      failure ??= `${STORE_LABEL[backend]}: ${code(e)}`
    }
  }
  if (failure) throw new TeamError(502, `Could not read ${id} (${failure}).`)
  return null
}

async function each(id: string, verb: string, fn: (c: ReturnType<typeof client>) => Promise<unknown>): Promise<void> {
  const failed: string[] = []
  for (const backend of BACKENDS) {
    try {
      await fn(client(backend))
    } catch (e) {
      console.error('[dev-credentials]', verb, id, backend, code(e))
      failed.push(`${STORE_LABEL[backend]} (${code(e)})`)
    }
  }
  if (failed.length) throw new TeamError(502, `Not ${verb} in ${failed.join(' and ')}. Try again.`)
}

/** Writes both stores, bringing a deleted secret back first. */
export const writeSecret = (id: string, value: string) =>
  each(id, 'saved', async (c) => {
    try {
      await c.put(id, value)
    } catch (e) {
      if (!isSecretError(e, 'Deleted')) throw e
      await c.restore(id)
      await c.put(id, value)
    }
  })

/** Recoverable delete in both stores. */
export const removeSecret = (id: string) => each(id, 'removed', (c) => c.remove(id, { recoveryDays: 7 }))
