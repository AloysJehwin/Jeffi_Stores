'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { ArrowLeft, ExternalLink, X } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { humanize } from '@/components/admin/kit/status'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import { teamWaName, type TeamWaContactPane, type TeamWaConversation } from '@controller/lib/team-whatsapp/types'
import Ltr from '@/components/ui/Ltr'

const linkCls = 'inline-flex h-control items-center gap-1.5 whitespace-nowrap rounded-lg border border-border-default px-2.5 text-xs text-foreground hover:bg-surface-secondary'
const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }

function flagText(t: ReturnType<typeof useTranslations>, v: unknown): string {
  if (v === true) return t('teamWa.contact.yes')
  if (v === false) return t('teamWa.contact.no')
  if (v == null || v === '') return '—'
  return typeof v === 'object' ? JSON.stringify(v) : String(v)
}

/** The right pane of a Team WhatsApp chat: the outreach contact, consent, the call that led here and the Showcase site. */
export default function TeamWaContact({ conv, contact, onClose }: { conv: TeamWaConversation | null; contact: TeamWaContactPane | null | undefined; onClose: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const f = createFormatters(useLocale())
  const name = conv ? teamWaName(conv) : ''
  const flags = Object.entries(contact?.flags ?? {})
  const call = contact?.lastCall ?? null

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-surface">
      <div className="flex shrink-0 items-center gap-2 border-b border-border-default bg-surface-secondary px-2 py-2.5">
        <button type="button" onClick={onClose} aria-label={t('support.info.close')} className="flex h-9 max-md:h-control w-9 max-md:w-control items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-elevated">
          <ArrowLeft className="h-5 w-5 lg:hidden" />
          <X className="hidden h-5 w-5 lg:block" />
        </button>
        <h2 className="text-base font-semibold text-foreground">{t('teamWa.contact.title')}</h2>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm">
        {conv && (
          <div className="flex flex-col items-center gap-2 text-center">
            <WaAvatar name={name} colorKey={conv.contactId ?? conv.id} size="lg" />
            <p dir="auto" className="max-w-full break-words font-semibold text-foreground">{name}</p>
            <p className="text-xs text-foreground-muted"><Ltr>{conv.phone}</Ltr></p>
          </div>
        )}
        {contact === undefined && <p className="text-center text-xs text-foreground-muted">{tc('status.loading')}</p>}
        {contact === null && <p className="text-center text-xs text-foreground-muted">{t('teamWa.contact.noContact')}</p>}
        {contact && (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
              {contact.businessName && (<><dt className="text-foreground-muted">{t('teamWa.contact.business')}</dt><dd className="min-w-0 break-words text-foreground">{contact.businessName}</dd></>)}
              {contact.ownerName && (<><dt className="text-foreground-muted">{t('teamWa.contact.owner')}</dt><dd className="min-w-0 break-words text-foreground">{contact.ownerName}</dd></>)}
              {contact.category && (<><dt className="text-foreground-muted">{t('teamWa.contact.category')}</dt><dd className="min-w-0 break-words text-foreground">{contact.category}</dd></>)}
              {contact.city && (<><dt className="text-foreground-muted">{t('teamWa.contact.city')}</dt><dd className="min-w-0 break-words text-foreground">{contact.city}</dd></>)}
              {contact.language && (<><dt className="text-foreground-muted">{t('teamWa.contact.language')}</dt><dd className="min-w-0 break-words text-foreground">{contact.language}</dd></>)}
              <dt className="text-foreground-muted">{t('teamWa.contact.stage')}</dt>
              <dd className="min-w-0"><Badge tone="muted">{humanize(contact.status)}</Badge></dd>
            </dl>

            <section aria-label={t('teamWa.contact.consent')} className="space-y-1 rounded-lg border border-border-default p-3 text-xs">
              <p className="font-medium text-foreground">{t('teamWa.contact.consent')}</p>
              {contact.optedOutAt ? (
                <p className="text-red-600 dark:text-red-400">{t('teamWa.contact.optedOut', { date: f.date(contact.optedOutAt, DAY) })}</p>
              ) : contact.consentWhatsappAt ? (
                <p className="text-foreground-secondary">{t('teamWa.contact.consentGiven', { date: f.date(contact.consentWhatsappAt, DAY) })}</p>
              ) : (
                <p className="text-amber-700 dark:text-amber-300">{t('teamWa.contact.noConsent')}</p>
              )}
            </section>

            {flags.length > 0 && (
              <section className="space-y-1">
                <p className="text-xs font-medium text-foreground">{t('teamWa.contact.flags')}</p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                  {flags.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-foreground-muted">{humanize(k)}</dt>
                      <dd className="min-w-0 break-words text-foreground">{flagText(t, v)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            <section className="space-y-1">
              <p className="text-xs font-medium text-foreground">{t('teamWa.contact.lastCall')}</p>
              {!call && <p className="text-xs text-foreground-muted">{t('teamWa.contact.noCall')}</p>}
              {call && (
                <div className="space-y-1.5 text-xs">
                  <p className="text-foreground-secondary">
                    {[call.startedAt ? f.date(call.startedAt, DAY) : null, call.durationS != null ? t('teamWa.contact.duration', { seconds: call.durationS }) : null, call.outcome ? humanize(call.outcome) : null].filter(Boolean).join(' · ')}
                  </p>
                  {call.summary && <p dir="auto" className="whitespace-pre-wrap break-words text-foreground">{call.summary}</p>}
                  {call.transcript.length > 0 && (
                    <details className="rounded-lg border border-border-default">
                      <summary className="cursor-pointer px-2.5 py-1.5 text-foreground-secondary max-md:py-3.5">{t('teamWa.contact.transcript', { count: call.transcript.length })}</summary>
                      <ol className="max-h-72 space-y-1 overflow-y-auto border-t border-border-default px-2.5 py-2">
                        {call.transcript.map((turn, i) => (
                          <li key={i} className="break-words">
                            <span className="font-medium text-foreground-secondary">{humanize(turn.role)}:</span> <span dir="auto" className="text-foreground">{turn.text}</span>
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                </div>
              )}
            </section>

            <div className="flex flex-wrap gap-2">
              <Link href={contact.href} className={linkCls}>
                {t('teamWa.contact.openContact')}
              </Link>
              {contact.showcase?.url && (
                <a href={contact.showcase.url} target="_blank" rel="noreferrer" className={linkCls}>
                  <ExternalLink className="h-3.5 w-3.5" /> {t('teamWa.contact.showcase')}
                </a>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
