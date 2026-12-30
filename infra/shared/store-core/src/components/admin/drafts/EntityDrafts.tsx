'use client'

import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate, type StoreRegion } from '@jeffi/i18n'
import { Card } from '@/components/admin/kit'
import { DraftLockBadge } from '@/components/admin/kit/draft-lock'
import type { DraftListing } from '@/lib/admin/draft-branches'

const btn = 'control-sm inline-flex items-center border border-border-secondary bg-surface text-foreground-secondary hover:bg-surface-secondary transition-colors'

const when = (at: string, locale: string, region?: StoreRegion) => formatDate(at, locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }, region?.timeZone, region?.country)

/** Start another draft (with an optional name): the Drafts card's action, and a list page's Drafts tab header. */
export function NewDraftForm({ start, back }: { start: (fd: FormData) => Promise<void>; back: string }) {
  const t = useTranslations('admin.core')
  return (
    <form action={start} className="flex items-center gap-2">
      <input type="hidden" name="_back" value={back} />
      <input type="hidden" name="_new" value="1" />
      <input name="_title" maxLength={120} aria-label={t('drafts.entity.namePlaceholder')} placeholder={t('drafts.entity.namePlaceholder')} className="control-sm w-40 min-w-0 rounded-md border border-border-secondary bg-surface px-2 text-xs" />
      <button type="submit" className={btn}>
        {t('drafts.entity.newDraft')}
      </button>
    </form>
  )
}

/**
 * View-page list of an entity's open drafts. `start` is the start*Draft server action: with
 * _draft it opens that draft (read-only when someone else holds it), with _new=1 it starts another.
 */
export default function EntityDrafts({
  drafts,
  start,
  back,
  me,
  noun,
}: {
  drafts: DraftListing[]
  start: (fd: FormData) => Promise<void>
  back: string
  me?: string | null
  noun: string
}) {
  const t = useTranslations('admin.core')
  const locale = useLocale()
  const region = useStoreConfig().region
  return (
    <Card
      title={t('drafts.entity.title')}
      hint={drafts.length ? `${drafts.length}` : undefined}
      action={<NewDraftForm start={start} back={back} />}
    >
      {drafts.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t('drafts.entity.empty', { noun })}</p>
      ) : (
        <ul className="divide-y divide-border-default/60">
          {drafts.map(d => {
            const mine = d.authorId === me
            return (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0 break-words">
                  <p className="text-sm font-medium text-foreground">
                    {d.title || (mine ? t('drafts.entity.yourDraft') : t('drafts.entity.theirDraft', { name: d.authorName ?? t('drafts.entity.anAdmin') }))}
                  </p>
                  <p className="text-xs text-foreground-muted">
                    {d.authorName ?? t('drafts.unknown')} · {t('drafts.entity.updated', { when: when(d.updatedAt, locale, region) })}
                    {d.behind > 0 && (
                      <span className="text-sky-600 dark:text-sky-400">
                        {' '}· {t('drafts.entity.behind', { count: d.behind })}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <DraftLockBadge lock={d.lock} mine={d.lock?.mine} />
                  <form action={start}>
                    <input type="hidden" name="_back" value={back} />
                    <input type="hidden" name="_draft" value={d.id} />
                    <button type="submit" className={btn}>
                      {d.lock && !d.lock.mine ? t('drafts.entity.view') : t('drafts.entity.open')}
                    </button>
                  </form>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
