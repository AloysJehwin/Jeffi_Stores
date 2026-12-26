'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Banner, Field, Fields } from '@/components/admin/kit'
import { useAp } from '@/contexts/AdminHostContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import type { EnquirySourceStatus, SourceTest } from '@/lib/enquiries/connection'
import { ENQUIRIES_PATH, enquirySource, needsStore } from '@/lib/enquiries/sources'
import { problemText } from './words'

/** What came in, when the site was last heard of, and what is wrong. */
export default function SourceHealth({ s, source, test }: { s: EnquirySourceStatus; source: string; test: SourceTest | null }) {
  const t = useTranslations('admin.customers')
  const ap = useAp()
  const sf = useStoreFormatters()
  const { push, pull } = enquirySource(s.id)
  const problem = test?.state === 'failed' ? { code: test.problem ?? '', said: test.said } : test ? null : s.problem
  const count = (n: number, query: string): ReactNode =>
    n ? (
      <Link href={ap(`${ENQUIRIES_PATH}?source=${s.id}${query}`)} className="font-medium text-foreground hover:text-accent-500 hover:underline">
        {sf.number(n)}
      </Link>
    ) : (
      sf.number(0)
    )
  const trouble = problem && (
    <>
      <p>{problemText(t, problem.code, source)}</p>
      {problem.said && <p className="mt-1 text-xs text-foreground-muted [overflow-wrap:anywhere]">{t('enquiries.health.said', { source, text: problem.said })}</p>}
    </>
  )
  const when = (iso: string | null) => (iso ? sf.dateTime(iso) : t('enquiries.health.none'))

  return (
    <div className="space-y-4">
      {problem && needsStore(problem.code) && <Banner ok={false}>{trouble}</Banner>}
      {problem && !needsStore(problem.code) && <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-sm">{trouble}</div>}
      {test?.state === 'read' && <Banner ok>{t('enquiries.test.read', { source, count: test.read })}</Banner>}
      {test?.state === 'waiting' && <p className="text-sm text-foreground-secondary">{test.nextAt ? t('enquiries.test.waiting', { source, time: sf.time(test.nextAt) }) : t('enquiries.test.idle')}</p>}
      {test?.state === 'idle' && <p className="text-sm text-foreground-secondary">{t('enquiries.test.idle')}</p>}
      <Fields cols={3}>
        <Field label={t('enquiries.health.total')} value={count(s.counts.total, '')} />
        <Field label={t('enquiries.status.new')} value={count(s.counts.fresh, '&status=new')} />
        <Field label={t('enquiries.health.week')} value={sf.number(s.counts.week)} />
        {push && <Field label={t('enquiries.health.lastPush')} value={when(s.lastPushAt)} />}
        {pull && s.fields.some(f => f.secret && f.set) && <Field label={t('enquiries.health.lastRead')} value={when(s.lastReadAt)} />}
      </Fields>
      {s.pausedUntil && !test && <p className="text-xs text-foreground-muted">{t('enquiries.health.paused', { source, time: sf.time(s.pausedUntil) })}</p>}
      {s.older && <p className="text-xs text-foreground-muted">{t('enquiries.health.older', { date: sf.date(s.older.from) })}</p>}
    </div>
  )
}
