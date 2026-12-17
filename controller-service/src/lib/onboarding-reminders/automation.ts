import { controlPlanePool } from '@/lib/tenant-registry'

// On/off switches for the platform's automatic jobs (platform_automations, one row per key; no row = on). Read by the
// job, set from Marketing > Campaigns > Automatic.

export const ONBOARDING_REMINDERS = 'onboarding_reminders'

export async function isAutomationOn(key: string): Promise<boolean> {
  const r = await controlPlanePool().query<{ enabled: boolean }>(`SELECT enabled FROM platform_automations WHERE key = $1`, [key])
  return r.rows[0]?.enabled ?? true
}

export async function setAutomation(key: string, enabled: boolean, by: string): Promise<void> {
  await controlPlanePool().query(
    `INSERT INTO platform_automations (key, enabled, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [key, enabled, by.slice(0, 255)]
  )
}
