import type { useTranslations } from 'next-intl'
import { DEDICATED_PRESETS, PRESETS, PRESET_DB_CLASS } from '@/lib/compute/presets'
import type { ComputeSpec, PresetKey } from '@/lib/compute/spec'
import type { QuoteLine } from '@controller/lib/compute/pricing'

type T = ReturnType<typeof useTranslations>

// Owner-facing words for compute: the size cards' names for server types and database classes, no AWS product names.
// A custom pick that matches no size keeps its raw name.
const SERVER_SIZE: Record<string, PresetKey> = Object.fromEntries(DEDICATED_PRESETS.map(k => [PRESETS[k].spec.node.type, k]))
const DB_SIZE: Record<string, PresetKey> = Object.fromEntries(DEDICATED_PRESETS.map(k => [PRESET_DB_CLASS[k], k]))

// i18n-keys: controller.ecom.compute.preset.*
export const presetLabel = (t: T, k: PresetKey): string => t(`compute.preset.${k}.label`)
export const serverSize = (t: T, type: string | null | undefined): string | null => (type && SERVER_SIZE[type] ? presetLabel(t, SERVER_SIZE[type]) : null)
export const dbSize = (t: T, cls: string | null | undefined): string | null => (cls && DB_SIZE[cls] ? presetLabel(t, DB_SIZE[cls]) : null)

/** e.g. "Small server · database on the same server". */
export function specSummary(t: T, s: ComputeSpec): string {
  const count = s.node.count
  const size = serverSize(t, s.node.type)
  const server =
    s.node.placement === 'pool'
      ? t('compute.summary.sharedServer')
      : size
        ? t('compute.summary.server', { count, size })
        : t('compute.summary.customServer', { count, type: String(s.node.type) })
  const dbName = dbSize(t, s.db.class)
  let db: string
  if (s.db.mode === 'shared') db = t('compute.summary.sharedDb')
  else if (s.db.mode === 'node') db = t('compute.summary.nodeDb')
  else {
    db = dbName
      ? t('compute.summary.separateDbSized', { size: dbName.toLowerCase(), gb: s.db.storageGb })
      : t('compute.summary.separateDb', { gb: s.db.storageGb })
    if (s.db.multiAz) db = t('compute.summary.withStandby', { db })
  }
  return `${server} · ${db}`
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A raw name matches only on its own, so t4g.small never matches inside db.t4g.small.
const rawName = (k: string) => new RegExp(`(?<![\\w.])${esc(k)}(?![\\w.])`, 'g')

function plainNames(t: T, detail: string): string {
  const names = [
    ...Object.entries(DB_SIZE).map(([raw, k]) => [raw, t('compute.line.sizeDatabase', { size: presetLabel(t, k).toLowerCase() })] as const),
    ...Object.entries(SERVER_SIZE).map(([raw, k]) => [raw, t('compute.line.sizeServer', { size: presetLabel(t, k).toLowerCase() })] as const),
  ]
  return names.reduce((d, [raw, name]) => d.replace(rawName(raw), name), detail)
}

// The sentences lib/compute/pricing writes around a name.
function plainDetail(t: T, detail: string): string {
  const d = plainNames(t, detail)
  const share = /^Share of a (.+) with (\d+) other stores$/.exec(d)
  if (share) return t('compute.line.share', { name: share[1], count: Number(share[2]) })
  const nodes = /^(\d+) × (.+), (\d+) GB disk$/.exec(d)
  if (nodes) return t('compute.line.nodes', { count: nodes[1], name: nodes[2], gb: nodes[3] })
  const standby = /^(.+), standby in a second zone$/.exec(d)
  if (standby) return t('compute.line.standby', { name: standby[1] })
  return d
}

function lineLabel(t: T, l: QuoteLine): string {
  if (l.key === 'node') {
    const count = Number(/\((\d+)\)$/.exec(l.label)?.[1] ?? 1)
    return count > 1 ? t('compute.line.servers', { count }) : t('compute.line.server')
  }
  if (l.key === 'db') return t('compute.line.database')
  if (l.key === 'storage') return t('compute.line.databaseStorage')
  if (l.key === 'db:disk') return t('compute.line.databaseDisk')
  if (l.key === 'db:snapshot') return t('compute.line.databaseSnapshots')
  if (l.key === 'platform') return t('compute.line.platform')
  return l.label
}

/** A quote line (lib/compute/pricing) in plain words. */
export function plainQuoteLine(t: T, l: QuoteLine): { label: string; detail: string } {
  if (l.key === 's3') return { label: t('compute.line.fileStorage'), detail: l.detail.replace(/ in S3$/, '') }
  if (l.key === 'ipv4') {
    const n = Number(l.detail.split(' ')[0]) || 1
    return { label: n > 1 ? t('compute.line.publicIps', { count: n }) : t('compute.line.publicIp'), detail: t('compute.line.perServer') }
  }
  if (l.key === 'platform') return { label: lineLabel(t, l), detail: t('compute.line.platformDetail') }
  return { label: lineLabel(t, l), detail: plainDetail(t, l.detail) }
}
