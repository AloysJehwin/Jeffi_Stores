'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useExportRows } from '@/components/admin/export/export-rows'
import { api, Badge, btnGhost } from '@/components/admin/kit/core'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { ListFilters } from '@/components/admin/kit/list-filters'
import { OUTREACH_FLAG_FIELDS } from '@/lib/filters/entities/outreach-contacts-flags'
import { OUTREACH_CONTACTS_FIELDS, OUTREACH_CONTACTS_KEY, OUTREACH_CONTACTS_SEARCH } from '@/lib/filters/fields/outreach-contacts'
import type { ContactStatus, OutreachContact } from '@controller/lib/outreach/types'
import { flagList } from '@controller/lib/outreach/flags'
import { API, BASE, CONTACT_KINDS, LANGUAGE_LABEL, maskPhone, STATUS_TONE } from './shared'
import { FlagBadges } from './FlagBadges'
import { useOutreachText, type OutreachText } from './outreach-text'

type Page = { rows: OutreachContact[]; total: number; page: number; pageSize: number }
const PAGE_SIZE = 50

export const StatusChip = ({ status }: { status: ContactStatus }) => {
  const text = useOutreachText()
  return <Badge tone={STATUS_TONE[status]}>{text.status(status)}</Badge>
}

/** The flag filters in the reader's language: flag_<name> per ready-made flag, then every other flag. */
const flagFilters = (text: OutreachText, section: string, other: string) =>
  OUTREACH_FLAG_FIELDS.map(f => {
    const name = f.key.replace(/^flag_/, '')
    if (!f.options) return { ...f, section, label: other }
    return { ...f, section, label: text.flagName(name), options: f.options.map(o => ({ ...o, label: text.flagValue(name, o.value) })) }
  })

export default function OutreachContactsClient() {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const text = useOutreachText()
  const sp = useSearchParams()
  // The filter bar keeps its params in the URL; the API gets them all but the tab.
  const query = useMemo(() => {
    const p = new URLSearchParams(sp?.toString() ?? '')
    p.delete('tab')
    p.delete('page')
    return p.toString()
  }, [sp])
  // Business leads or store owners: the kinds live in their own programs.
  const [kind, setKind] = useState<(typeof CONTACT_KINDS)[number]['value']>('lead')
  const program = CONTACT_KINDS.find(k => k.value === kind)?.program ?? null
  const scope = `${kind}|${query}`
  const [pageAt, setPageAt] = useState({ query: scope, page: 1 })
  // A new filter query or kind starts on page 1.
  const page = pageAt.query === scope ? pageAt.page : 1
  const setPage = (n: number) => setPageAt({ query: scope, page: n })
  const [data, setData] = useState<Page | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The request on screen; a newer one in flight dims the rows.
  const reqKey = `${program}|${query}|${page}`
  const [loadedKey, setLoadedKey] = useState('')

  useEffect(() => {
    let live = true
    const p = new URLSearchParams(query)
    p.set('page', String(page))
    p.set('pageSize', String(PAGE_SIZE))
    if (program) p.set('program', program)
    api<Page>(`${API}/contacts?${p}`).then(({ ok, data: d }) => {
      if (!live) return
      setLoadedKey(reqKey)
      if (!ok) return setError(d.error || t('outreach.contacts.loadFailed'))
      setError(null)
      setData(d)
    })
    return () => {
      live = false
    }
  }, [reqKey, query, page, program, t])

  const fields = useMemo(() => [...OUTREACH_CONTACTS_FIELDS, ...flagFilters(text, t('outreach.contacts.flags'), t('outreach.contacts.otherFlags'))], [text, t])
  useExportRows(OUTREACH_CONTACTS_KEY, data?.rows.map(r => r.id))
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label={t('outreach.contacts.kind')} className="flex flex-wrap gap-2">
        {CONTACT_KINDS.map(k => (
          <button
            key={k.value}
            type="button"
            role="radio"
            aria-checked={kind === k.value}
            onClick={() => setKind(k.value)}
            className={`h-control rounded-lg border px-3 text-sm ${kind === k.value ? 'border-accent-500 bg-surface-secondary text-foreground' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
          >
            {/* i18n-keys: controller.console.outreach.audienceGroup.* */}
            {t(`outreach.audienceGroup.${k.value}`)}
          </button>
        ))}
      </div>
      <ListFilters entity={OUTREACH_CONTACTS_KEY} fields={fields} search={{ ...OUTREACH_CONTACTS_SEARCH, placeholder: t('outreach.contacts.searchPlaceholder') }} noun={t('outreach.contacts.noun')} tab="contacts" exportable />

      {error && <p className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>}
      <ListBusy busy={loadedKey !== reqKey} dim={!!data}>
        <div className="space-y-4">
          {!data && !error && <div className="h-48 rounded-xl border border-border-default bg-surface-elevated animate-pulse" />}
          {data && !data.rows.length && (
            <div className="rounded-xl border border-border-default bg-surface-elevated p-6 max-md:p-4 text-center text-sm text-foreground-muted">{t('outreach.contacts.empty')}</div>
          )}
          {data && !!data.rows.length && (
            <>
              <div className="md:hidden space-y-2">
                {data.rows.map(c => (
                  <Link key={c.id} href={`${BASE}/contacts/${c.id}`} className="block rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground truncate" title={c.business_name ?? undefined}>{c.business_name}</span>
                      <StatusChip status={c.status} />
                    </div>
                    <div className="text-xs text-foreground-muted truncate" title={c.city || undefined}>
                      {maskPhone(c.phone)} · {c.city || '-'} · {(c.language && LANGUAGE_LABEL[c.language]) || '-'}
                    </div>
                    <div className="text-xs text-foreground-muted">
                      {t('outreach.contacts.attemptCount', { count: String(c.attempts) })}{c.next_attempt_at ? ` · ${t('outreach.contacts.next', { date: text.when(c.next_attempt_at) })}` : ''}
                    </div>
                    <FlagBadges flags={c.flags} max={2} />
                  </Link>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-start text-xs text-foreground-muted border-b border-border-default [&>th]:font-medium">
                      <th className="px-3 py-2">{kind === 'owner' ? t('outreach.contacts.store') : t('outreach.contacts.business')}</th>
                      <th className="px-3 py-2">{t('outreach.contacts.phone')}</th>
                      <th className="px-3 py-2">{t('outreach.contacts.city')}</th>
                      <th className="px-3 py-2">{t('outreach.contacts.language')}</th>
                      <th className="px-3 py-2">{t('outreach.contacts.status')}</th>
                      <th className="px-3 py-2">{t('outreach.contacts.flags')}</th>
                      <th className="px-3 py-2 text-end">{t('outreach.contacts.attempts')}</th>
                      <th className="px-3 py-2">{t('outreach.contacts.nextAttempt')}</th>
                      <th className="px-3 py-2">{t('outreach.contacts.site')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map(c => (
                      <tr key={c.id} className="border-t border-border-default/60">
                        <td className="px-3 py-2">
                          <Link href={`${BASE}/contacts/${c.id}`} className="font-medium text-foreground hover:underline">
                            {c.business_name}
                          </Link>
                        </td>
                        <td className="px-3 py-2 tabular-nums">{maskPhone(c.phone)}</td>
                        <td className="px-3 py-2">{c.city || '-'}</td>
                        <td className="px-3 py-2">{(c.language && LANGUAGE_LABEL[c.language]) || '-'}</td>
                        <td className="px-3 py-2">
                          <StatusChip status={c.status} />
                        </td>
                        <td className="px-3 py-2">{flagList(c.flags).length ? <FlagBadges flags={c.flags} max={2} /> : '-'}</td>
                        <td className="px-3 py-2 text-end tabular-nums">{c.attempts}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{text.when(c.next_attempt_at)}</td>
                        <td className="px-3 py-2">
                          {c.showcase_site_id ? (
                            <Link href={`${BASE}/contacts/${c.id}#site`} className="text-accent-500 hover:underline">
                              {t('outreach.contacts.site')}
                            </Link>
                          ) : (
                            '-'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between text-xs text-foreground-muted">
                <span>{t('outreach.contacts.total', { count: data.total.toLocaleString('en-IN') })}</span>
                <div className="flex items-center gap-2">
                  <button type="button" className={btnGhost} disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    {t('outreach.actions.previous')}
                  </button>
                  <span>
                    {page} / {pages}
                  </span>
                  <button type="button" className={btnGhost} disabled={page >= pages} onClick={() => setPage(page + 1)}>
                    {tc('actions.next')}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </ListBusy>
    </div>
  )
}
