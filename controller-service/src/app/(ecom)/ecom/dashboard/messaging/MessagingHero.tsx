'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowRight, Check } from 'lucide-react'
import { Zari } from '../../_ui/motion'
import { CHANNEL_ICON, MESSAGING_POINT_KEYS, WhatsAppPreview } from '../../_ui/service-previews'

const CHANNELS = [['whatsapp', 'WhatsApp'], ['sms', 'SMS']] as const
const EASE = [0.2, 0.7, 0.2, 1] as const

// i18n-keys: controller.ecom.site.apiPoints.messaging.*
/** The log tab's header: what the API sends, in a phone that types it in. What the phone shows is sample data. */
export default function MessagingHero({ storeName }: { storeName?: string }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const [channel, setChannel] = useState<'whatsapp' | 'sms'>('whatsapp')
  const [typed, setTyped] = useState<string | null>(null)
  useEffect(() => {
    const id = setTimeout(() => setTyped(channel), 900)
    return () => clearTimeout(id)
  }, [channel])
  const arrived = reduce || typed === channel

  return (
    <section className="org-band-burgundy overflow-hidden rounded-[2rem]">
      <Zari />
      <div className="grid grid-cols-1 gap-8 p-5 max-md:p-4 sm:p-8 md:grid-cols-[minmax(0,1fr)_20rem] md:items-center">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-widest opacity-75">{t('site.api.messagingEyebrow')}</p>
          <h2 className="mt-2 font-display text-2xl font-black leading-tight [overflow-wrap:anywhere] sm:text-3xl">{t('site.api.messagingTitle')}</h2>
          <ul className="mt-5 space-y-2.5 text-sm">
            {MESSAGING_POINT_KEYS.map((k, i) => (
              <motion.li key={k} className="flex items-start gap-2.5"
                initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.1 + i * 0.07, ease: EASE }}>
                <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{t(k)}</span>
              </motion.li>
            ))}
          </ul>
          <Link href="/dashboard/api-keys" className="ecom-sheen mt-6 inline-flex min-h-11 max-md:min-h-control max-w-full items-center gap-2 rounded-full border border-current px-5 text-sm font-semibold ecom-focus">
            <span className="truncate">{t('site.api.getKey')}</span>
            <ArrowRight aria-hidden className="h-4 w-4 shrink-0" />
          </Link>
        </div>

        <div className="mx-auto w-full min-w-0 max-w-[20rem]">
          <div className="ecom-float-slow rounded-[2.25rem] border border-[var(--org-gold)] bg-surface-elevated p-2.5 text-foreground shadow-2xl">
            <div aria-hidden className="mx-auto mb-2.5 h-1.5 w-16 rounded-full org-sand" />
            <div className="flex min-h-[19.5rem] flex-col justify-end overflow-hidden rounded-[1.75rem] org-sand p-2" aria-hidden>
              {!arrived ? (
                <div className="flex w-fit items-center gap-1 rounded-2xl rounded-es-sm bg-surface-elevated px-3.5 py-3">
                  {[0, 1, 2].map(i => (
                    <motion.span key={i} className="h-1.5 w-1.5 rounded-full bg-[var(--org-burgundy)]"
                      animate={{ y: [0, -4, 0] }} transition={{ duration: 0.6, delay: i * 0.12, repeat: Infinity }} />
                  ))}
                </div>
              ) : (
                <motion.div key={channel} initial={reduce ? false : { opacity: 0, y: 16, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.5, ease: EASE }}>
                  {channel === 'whatsapp' ? <WhatsAppPreview /> : (
                    <div className="max-w-[15rem] rounded-2xl rounded-es-sm bg-surface-elevated px-3.5 py-3 text-[13px] leading-snug shadow-sm [overflow-wrap:anywhere]">
                      {t('messaging.hero.smsText', { code: '4821', store: storeName || t('messaging.thisStore') })}
                    </div>
                  )}
                </motion.div>
              )}
            </div>
          </div>
          <div role="group" aria-label={t('messaging.hero.previewAria')} className="mt-4 flex justify-center gap-2">
            {CHANNELS.map(([key, label]) => {
              const Icon = CHANNEL_ICON[key]
              const on = channel === key
              return (
                <button key={key} type="button" aria-pressed={on} onClick={() => setChannel(key)}
                  className={`inline-flex min-h-11 max-md:min-h-control items-center gap-1.5 rounded-full border border-current px-4 text-xs font-semibold ecom-focus ${on ? 'bg-[var(--org-band-text)]' : ''}`}>
                  <span className={`inline-flex items-center gap-1.5 ${on ? 'text-[var(--org-band)]' : ''}`}>
                    <Icon aria-hidden className="h-4 w-4" />
                    {label}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-center text-[11px] opacity-70">{t('messaging.hero.sample')}</p>
        </div>
      </div>
    </section>
  )
}
