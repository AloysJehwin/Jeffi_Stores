// App-level origin lock (infra/docs/plans/EDGE_CDN_RATE_LIMITING.md, section D). A request for a CloudFront-fronted host that
// came through Traefik must carry the origin secret CloudFront adds, or it went round the edge (cache, WAF, rate limits).
import { isEdgeRequest } from './client-ip'

type HeaderBag = { get(name: string): string | null }

const DEFAULT_FRONTED_HOSTS = 'jeffistores.in,www.jeffistores.in,forms.jeffistores.in'

const bareHost = (host: string) => host.trim().toLowerCase().replace(/:\d+$/, '')

/** True when the request is to be refused with a 403. Never while EDGE_ORIGIN_ENFORCE is not 1 or EDGE_ORIGIN_SECRET is unset. */
export function originLockRefuses(headers: HeaderBag): boolean {
  if (process.env.EDGE_ORIGIN_ENFORCE !== '1' || !process.env.EDGE_ORIGIN_SECRET) return false
  // In-cluster callers (CronJobs, probes, publish refreshes) reach the pod by service name and carry neither header.
  if (!headers.get('x-forwarded-for') && !headers.get('x-real-ip')) return false
  const fronted = new Set((process.env.EDGE_FRONTED_HOSTS || DEFAULT_FRONTED_HOSTS).split(',').map(bareHost).filter(Boolean))
  // The layout takes the host from x-forwarded-host first, so every value of it counts, not only Host.
  const hosts = [headers.get('host') ?? '', ...(headers.get('x-forwarded-host') ?? '').split(',')]
  if (!hosts.some(h => h.trim() && fronted.has(bareHost(h)))) return false
  return !isEdgeRequest(headers)
}
