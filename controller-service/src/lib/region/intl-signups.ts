import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'

// Whether stores outside India can get past the waitlist. A platform_infra row wins when it holds true or false, so
// staff can switch it without a deploy; otherwise the INTL_SIGNUPS_ENABLED environment variable. Off by default.
export const INTL_SIGNUPS_SETTING = 'intl_signups_enabled'

export async function intlSignupsEnabled(): Promise<boolean> {
  const value = await controlPlanePool()
    .query<{ value: string | null }>('SELECT value FROM platform_infra WHERE key = $1', [INTL_SIGNUPS_SETTING])
    .then(r => r.rows[0]?.value?.trim().toLowerCase() ?? null)
    .catch(() => null)
  if (value === 'true' || value === 'false') return value === 'true'
  return process.env.INTL_SIGNUPS_ENABLED === 'true'
}
