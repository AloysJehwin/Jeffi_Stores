import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'

/**
 * A switch for the whole platform, off by default. A platform_infra row wins when it holds true or false, so staff can
 * turn it without a deploy; otherwise the environment variable.
 */
export async function platformSwitch(setting: string, env: string): Promise<boolean> {
  const value = await controlPlanePool()
    .query<{ value: string | null }>('SELECT value FROM platform_infra WHERE key = $1', [setting])
    .then(r => r.rows[0]?.value?.trim().toLowerCase() ?? null)
    .catch(() => null)
  if (value === 'true' || value === 'false') return value === 'true'
  return process.env[env] === 'true'
}
