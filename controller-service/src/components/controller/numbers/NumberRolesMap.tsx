'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { AlertTriangle, MessageCircle, MessageSquareText, PhoneCall } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import type { Tone } from '@/components/admin/kit/tones'
import { showNumber } from '@/lib/messaging/number-map'
import type { NumberMap, NumberRow, NumberWarning, ResolvedUse, ShownPlace, UseChannel } from '@/lib/messaging/number-roles'

// Providers → Numbers: one row per number, every use that resolves to it (own row, borrowed, platform default or a
// setting), where people see it, and what breaks the separation rule. Bindings are edited in the cards below.

// i18n-keys: controller.console.numbers.map.*

const PROVIDER_NAME: Record<string, string> = { twilio: 'Twilio', aws: 'AWS', meta: 'Meta', exotel: 'Exotel' }
const CHANNEL_ICON: Record<UseChannel, typeof PhoneCall> = { whatsapp: MessageCircle, sms: MessageSquareText, voice: PhoneCall }
const STATUS_TONE: Record<NumberRow['status'], Tone> = { active: 'green', pending: 'amber', env: 'blue', setting: 'blue', shown: 'muted' }
const SHOWN_KEY: Record<ShownPlace, string> = { site_phone: 'sitePhone', site_whatsapp: 'siteWhatsapp', staff_only_reply: 'staffOnlyReply', caller_id: 'callerId' }
/** Where an unbound use is set. */
const BIND_HREF: Partial<Record<ResolvedUse['holder'], string>> = { team: '#team', api: '#api', ecom: '#ecom', caller: '/providers' }

const linkCls = 'text-xs font-medium text-primary-600 hover:underline dark:text-primary-400'

export default function NumberRolesMap({ map }: { map: NumberMap }) {
  const t = useTranslations('controller.console')
  const role = (u: Pick<ResolvedUse, 'role'>) => t(`numbers.map.roles.${u.role}`)
  const source = (u: ResolvedUse) =>
    u.waiting ? t('numbers.map.source.waiting')
      : u.source === 'borrowed' && u.from ? t('numbers.map.source.borrowed', { from: t(`numbers.map.holders.${u.from}`) })
        : t(`numbers.map.source.${u.source}`)
  const warning = (w: NumberWarning) =>
    w.kind === 'crossing'
      ? t('numbers.map.warn.crossing', { role: role(w), with: w.with.map(r => t(`numbers.map.roles.${r}`)).join(', ') })
      : t('numbers.map.warn.shownUnlinked', { place: t(`numbers.map.shown.${SHOWN_KEY[w.place]}`) })
  const crossings = map.warnings.filter(w => w.kind === 'crossing').length

  return (
    <Card title={t('numbers.map.title')} hint={t('numbers.map.hint')}>
      <div className="space-y-3">
        <p className={`flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${crossings ? 'bg-red-500/5 text-red-600 dark:text-red-400' : 'bg-green-500/5 text-green-700 dark:text-green-400'}`} role="status">
          {crossings ? <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : null}
          {crossings ? t('numbers.map.crossings', { count: crossings }) : t('numbers.map.allClear')}
        </p>
        <ul className="divide-y divide-border-default rounded-xl border border-border-default">
          {map.numbers.map(n => (
            <li key={n.digits} className="space-y-2 p-3 sm:p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold text-foreground">{showNumber(n.number)}</span>
                <Badge tone={STATUS_TONE[n.status]}>{t(`numbers.map.status.${n.status}`)}</Badge>
                {n.providers.map(p => (
                  <Badge key={p}>{PROVIDER_NAME[p] ?? p}</Badge>
                ))}
                <span className="ms-auto inline-flex items-center gap-1.5 text-foreground-muted">
                  {n.channels.map(c => {
                    const Icon = CHANNEL_ICON[c]
                    return <Icon key={c} aria-label={t(`numbers.map.channels.${c}`)} className="h-3.5 w-3.5" />
                  })}
                </span>
              </div>
              {n.uses.length > 0 && (
                <ul className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
                  {n.uses.map(u => (
                    <li key={u.role} className="min-w-0 text-xs">
                      <span className="font-medium text-foreground">{role(u)}</span>
                      <span className="text-foreground-muted"> · {source(u)}</span>
                      <span className="block break-words text-foreground-muted">{t(`numbers.map.uses.${u.role}`)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {n.shown.length > 0 && (
                <p className="text-xs text-foreground-muted">
                  {t('numbers.map.shownAs', { places: n.shown.map(p => t(`numbers.map.shown.${SHOWN_KEY[p]}`)).join(', ') })}
                </p>
              )}
              {n.warnings.map((w, i) => (
                <p key={i} className={`flex items-start gap-1.5 text-xs ${w.kind === 'crossing' ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'}`}>
                  <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 break-words">
                    {warning(w)}
                    {w.kind === 'crossing' && BIND_HREF[n.uses.find(u => u.role === w.role)?.holder ?? 'customer'] && (
                      <>
                        {' '}
                        <a href={BIND_HREF[n.uses.find(u => u.role === w.role)!.holder]} className={linkCls}>{t('numbers.map.bind')}</a>
                      </>
                    )}
                  </span>
                </p>
              ))}
            </li>
          ))}
          {map.unbound.map(u => (
            <li key={u.role} className="flex flex-wrap items-center gap-2 p-3 text-xs sm:p-4">
              <span className="font-medium text-foreground">{role(u)}</span>
              <Badge tone="amber">{t('numbers.map.status.unbound')}</Badge>
              <span className="min-w-0 break-words text-foreground-muted">{t(`numbers.map.uses.${u.role}`)}</span>
              {BIND_HREF[u.holder] ? (
                BIND_HREF[u.holder]!.startsWith('#') ? (
                  <a href={BIND_HREF[u.holder]} className={`ms-auto max-md:relative max-md:hit-44 ${linkCls}`}>{t('numbers.map.bind')}</a>
                ) : (
                  <Link href={BIND_HREF[u.holder]!} className={`ms-auto max-md:relative max-md:hit-44 ${linkCls}`}>{t('numbers.map.setInProviders')}</Link>
                )
              ) : (
                <span className="ms-auto text-foreground-muted">{t(`numbers.map.setElsewhere.${u.holder}`)}</span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}
