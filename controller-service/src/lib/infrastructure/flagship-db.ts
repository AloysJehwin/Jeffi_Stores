// Whether the flagship database is the managed Azure flexible server (infra/deploy/azure/postgres) rather than the pod: the
// services' URL names it once infra/deploy/azure/pg-managed/switch.sh has rewritten their secrets.
const MANAGED = /\.postgres\.database\.azure\.com$/i

export function managedDbHost(url = process.env.CONTROL_PLANE_DATABASE_URL || process.env.DATABASE_URL || ''): string | null {
  try {
    const host = new URL(url).hostname
    return MANAGED.test(host) ? host : null
  } catch {
    return null
  }
}
