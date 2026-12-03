import type { SyncResult, TransferResult } from '@/lib/google-workspace/types'

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function transferSummary(r: TransferResult, verb: 'Imported' | 'Saved'): string {
  const parts = [`${verb} ${count(r.files, 'file')}`]
  if (r.skipped.length) parts.push(`${r.skipped.length} left out`)
  if (r.more) parts.push('more remain, run it again with a smaller selection')
  return parts.join(' · ')
}

export function syncSummary(r: SyncResult): string {
  if (!r.pulled && !r.pushed && !r.skipped.length && !r.more) return 'Already in sync'
  const parts = [`${count(r.pulled, 'file')} from Google`, `${count(r.pushed, 'file')} to Google`]
  if (r.skipped.length) parts.push(`${r.skipped.length} left out`)
  if (r.more) parts.push('more remain, sync again')
  return parts.join(' · ')
}
