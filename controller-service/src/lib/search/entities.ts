import { controlPlanePool } from '@/lib/tenant-registry'
import type { AdminEntityGroup, AdminEntityHit } from '@/lib/admin/search/types'
import { hasControllerScope, type ControllerScope, type ScopeHolder } from '@/lib/controller-auth/roles'
import { TENANT_DETAIL_TABS } from './page-tabs'

// Record search for the controller top bar. Each type runs only when the member holds that area's read scope; the
// href is the page that shows it, which the middleware gates on the same scope.

const PER_GROUP = 5

type Row = Record<string, any>

interface Source {
  type: string
  label: string
  scope: ControllerScope
  run: (like: string, prefix: string) => Promise<AdminEntityHit[]>
}

const pool = () => controlPlanePool()
const escapeLike = (s: string) => s.replace(/[\\%_]/g, m => `\\${m}`)
const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ') || undefined

const tenantHit = (r: Row): AdminEntityHit => ({
  id: r.id,
  label: r.display_name || r.slug,
  sublabel: join(r.slug !== r.display_name ? r.slug : null, r.owner_email, r.status),
  href: `/tenants/${r.id}`,
})

const SOURCES: Source[] = [
  {
    type: 'tenants',
    label: 'Stores',
    scope: 'tenants:read',
    async run(like, prefix) {
      const r = await pool().query(
        `SELECT t.id, t.slug, t.display_name, t.status, oe.email AS owner_email
           FROM tenants t
           LEFT JOIN LATERAL (SELECT o.email FROM owner_tenants ot JOIN owners o ON o.id = ot.owner_id WHERE ot.tenant_id = t.id ORDER BY (ot.role = 'owner') DESC, ot.created_at LIMIT 1) oe ON true
          WHERE t.slug ILIKE $1 OR t.display_name ILIKE $1 OR oe.email ILIKE $1
          ORDER BY (t.slug ILIKE $2) DESC, (t.display_name ILIKE $2) DESC, t.created_at DESC
          LIMIT $3`,
        [like, prefix, PER_GROUP]
      )
      return r.rows.map(tenantHit)
    },
  },
  {
    type: 'owners',
    label: 'Owners',
    scope: 'tenants:read',
    async run(like, prefix) {
      // An owner opens as their (first) store; owners with none have nowhere to go.
      const r = await pool().query(
        `SELECT o.id, o.name, o.email, t.id AS tenant_id, t.display_name, t.slug
           FROM owners o
           JOIN LATERAL (SELECT t.id, t.display_name, t.slug FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id WHERE ot.owner_id = o.id ORDER BY ot.created_at LIMIT 1) t ON true
          WHERE o.email ILIKE $1 OR o.name ILIKE $1
          ORDER BY (o.email ILIKE $2) DESC, (o.name ILIKE $2) DESC, o.created_at DESC
          LIMIT $3`,
        [like, prefix, PER_GROUP]
      )
      return r.rows.map((x: Row) => ({ id: x.id, label: x.name || x.email, sublabel: join(x.name ? x.email : null, x.display_name || x.slug), href: `/tenants/${x.tenant_id}` }))
    },
  },
  {
    type: 'team',
    label: 'Team members',
    scope: 'team:read',
    async run(like, prefix) {
      const r = await pool().query(
        `SELECT id, name, email, role, status FROM controller_users
          WHERE status <> 'removed' AND (email ILIKE $1 OR name ILIKE $1)
          ORDER BY (email ILIKE $2) DESC, (name ILIKE $2) DESC, created_at DESC
          LIMIT $3`,
        [like, prefix, PER_GROUP]
      )
      return r.rows.map((x: Row) => ({ id: x.id, label: x.name || x.email, sublabel: join(x.name ? x.email : null, x.role, x.status), href: '/team' }))
    },
  },
  {
    type: 'support',
    label: 'Support conversations',
    scope: 'support:read',
    async run(like) {
      const r = await pool().query(
        `SELECT c.id, c.subject, c.contact_name, c.contact_email, c.channel, c.status, o.email AS owner_email, t.display_name AS tenant_name
           FROM owner_support_conversations c
           LEFT JOIN owners o ON o.id = c.owner_id
           LEFT JOIN tenants t ON t.id = c.tenant_id
          WHERE c.subject ILIKE $1 OR c.contact_name ILIKE $1 OR c.contact_email ILIKE $1 OR o.email ILIKE $1 OR o.name ILIKE $1 OR t.display_name ILIKE $1
          ORDER BY COALESCE(c.last_message_at, c.created_at) DESC
          LIMIT $2`,
        [like, PER_GROUP]
      )
      return r.rows.map((x: Row) => ({
        id: x.id,
        label: x.subject || x.contact_name || x.owner_email || x.contact_email || 'Conversation',
        sublabel: join(x.tenant_name, x.channel, x.status),
        href: `/support?c=${x.id}`,
      }))
    },
  },
  {
    type: 'provisioning',
    label: 'Provisioning jobs',
    scope: 'infrastructure:read',
    async run(like) {
      const r = await pool().query(
        `SELECT j.id, j.tenant_id, j.step, j.status, t.slug, t.display_name
           FROM provisioning_jobs j JOIN tenants t ON t.id = j.tenant_id
          WHERE t.slug ILIKE $1 OR t.display_name ILIKE $1 OR j.step ILIKE $1 OR j.status ILIKE $1
          ORDER BY j.created_at DESC
          LIMIT $2`,
        [like, PER_GROUP]
      )
      return r.rows.map((x: Row) => ({ id: x.id, label: x.display_name || x.slug, sublabel: join(x.step, x.status), href: `/tenants/${x.tenant_id}?tab=provisioning` }))
    },
  },
]

/** "acme kyc" → the stores matching "acme" opened on their KYC tab, ahead of the plain store hits. */
function tabQuery(query: string): { tab: { key: string; label: string }; rest: string } | null {
  const words = query.split(/\s+/).filter(Boolean)
  if (words.length < 2) return null
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i].toLowerCase()
    if (w.length < 3) continue
    const tab = TENANT_DETAIL_TABS.find(t => t.key === w || t.label.toLowerCase().startsWith(w))
    if (tab) return { tab, rest: words.filter((_, j) => j !== i).join(' ') }
  }
  return null
}

export async function searchControllerRecords(q: string, who: ScopeHolder): Promise<AdminEntityGroup[]> {
  const query = q.trim()
  if (query.length < 2) return []
  const sources = SOURCES.filter(s => hasControllerScope(who, s.scope))
  const likeOf = (t: string) => ({ like: `%${escapeLike(t)}%`, prefix: `${escapeLike(t)}%` })
  const jump = hasControllerScope(who, 'tenants:read') ? tabQuery(query) : null
  const [jumpHits, ...results] = await Promise.all([
    jump ? SOURCES[0].run(likeOf(jump.rest).like, likeOf(jump.rest).prefix).catch(() => [] as AdminEntityHit[]) : Promise.resolve([] as AdminEntityHit[]),
    ...sources.map(s => {
      const { like, prefix } = likeOf(query)
      return s.run(like, prefix).catch(() => [] as AdminEntityHit[])
    }),
  ])
  const groups: AdminEntityGroup[] = []
  if (jump && jumpHits.length) {
    groups.push({
      type: 'tenant_tabs',
      label: `Stores · ${jump.tab.label}`,
      items: jumpHits.slice(0, 3).map(h => ({ ...h, id: `${h.id}:${jump.tab.key}`, label: `${h.label} › ${jump.tab.label}`, href: `${h.href}?tab=${jump.tab.key}` })),
    })
  }
  sources.forEach((s, i) => {
    const items = results[i].slice(0, PER_GROUP)
    if (items.length) groups.push({ type: s.type, label: s.label, items })
  })
  return groups
}
