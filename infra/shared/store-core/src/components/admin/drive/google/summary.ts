import { useTranslations } from 'next-intl'
import type { SyncResult, TransferResult } from '@/lib/google-workspace/types'

/** The one-line results of a Drive transfer or sync. */
export function useGoogleSummary() {
  const t = useTranslations('admin.kit')

  const transferSummary = (r: TransferResult, verb: 'Imported' | 'Saved'): string => {
    const parts = [verb === 'Imported' ? t('drive.google.summary.imported', { count: r.files }) : t('drive.google.summary.saved', { count: r.files })]
    if (r.skipped.length) parts.push(t('drive.google.summary.leftOut', { count: r.skipped.length }))
    if (r.more) parts.push(t('drive.google.summary.moreSmaller'))
    return parts.join(' · ')
  }

  const syncSummary = (r: SyncResult): string => {
    if (!r.pulled && !r.pushed && !r.skipped.length && !r.more) return t('drive.google.summary.inSync')
    const parts = [t('drive.google.summary.fromGoogle', { count: r.pulled }), t('drive.google.summary.toGoogle', { count: r.pushed })]
    if (r.skipped.length) parts.push(t('drive.google.summary.leftOut', { count: r.skipped.length }))
    if (r.more) parts.push(t('drive.google.summary.moreSync'))
    return parts.join(' · ')
  }

  return { transferSummary, syncSummary }
}
