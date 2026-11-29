import type { Tone } from '@/components/admin/kit/tones'

export const CLOUD_LABEL: Record<string, string> = { aws: 'AWS', azure: 'Azure', local: 'Local', unknown: 'Unknown' }

export const cores = (n: number | null | undefined) => (n == null ? '—' : n >= 10 || Number.isInteger(n) ? n.toFixed(0) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''))

export function gib(bytes: number | null | undefined): string {
  if (bytes == null) return '—'
  const g = bytes / 1024 ** 3
  return g >= 10 ? `${g.toFixed(0)} GiB` : `${g.toFixed(1)} GiB`
}

export const share = (part: number | null | undefined, whole: number | null | undefined) =>
  part == null || !whole ? null : Math.max(0, Math.min(1, part / whole))

export const usageTone = (f: number | null): Tone => (f == null ? 'muted' : f >= 0.9 ? 'red' : f >= 0.75 ? 'amber' : 'green')

export const inrWhole = (n: number | null | undefined) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`)

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—'
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}
