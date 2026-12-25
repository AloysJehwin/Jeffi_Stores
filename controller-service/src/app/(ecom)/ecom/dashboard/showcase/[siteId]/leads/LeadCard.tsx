'use client'

import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ChevronDown, Loader2, Mail, MessageCircle, Phone } from 'lucide-react'
import type { ShowcaseLead } from '@/lib/showcase/store'
import { phoneLinks } from '@/lib/showcase/phone'
import Truncate from '../../Truncate'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'
import Ltr from '@/components/ui/Ltr'

// formatDate takes the store's zone on the server render and in the browser alike (a server in UTC would otherwise disagree).
const WHEN: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }
const EASE = [0.2, 0.7, 0.2, 1] as const

const chip = 'inline-flex max-w-full items-center gap-1.5 rounded-full border border-border-default px-3 py-1 text-xs font-medium text-foreground hover:bg-surface-secondary max-sm:min-h-11'

type Props = { lead: ShowcaseLead; index: number; open: boolean; busy: boolean; marking: boolean; onToggle: () => void; onMark: () => void }

/** One enquiry: slides in, and folds to a line once handled. */
export default function LeadCard({ lead: l, index, open, busy, marking, onToggle, onMark }: Props) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const zone = useStoreZone()
  const reduce = useReducedMotion()
  const when = (iso: string) => formatDate(iso, locale, WHEN, zone)
  const { tel, whatsapp: wa } = l.phone ? phoneLinks(l.phone) : { tel: '', whatsapp: '' }

  return (
    <motion.li
      layout={reduce ? false : 'position'}
      initial={reduce ? false : { opacity: 0, x: -28 }}
      animate={{ opacity: 1, x: 0, transition: { duration: 0.45, delay: reduce ? 0 : Math.min(index, 8) * 0.07, ease: EASE } }}
      exit={{ opacity: 0, x: 28, transition: { duration: reduce ? 0 : 0.2 } }}
      className="relative overflow-hidden rounded-[1.5rem] border border-border-default bg-surface-elevated p-5"
      style={l.readAt ? undefined : { borderColor: 'var(--org-burgundy)' }}
    >
      {!l.readAt && <span aria-hidden className="absolute inset-y-0 start-0 w-1.5 ecom-accent-bg" />}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-full font-display text-base font-black sm:inline-flex ${l.readAt ? 'org-sand text-foreground-secondary' : 'org-rose org-burgundy-text'}`}>
            {l.name.trim().charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {!l.readAt && <span role="img" aria-label={t('showcase.leads.unhandled')} className="h-2 w-2 shrink-0 rounded-full ecom-accent-bg" />}
              <h2 className={`min-w-0 break-words text-base text-foreground ${l.readAt ? 'font-semibold' : 'font-black'}`}>{l.name}</h2>
            </div>
            <p className="mt-0.5 text-xs text-foreground-muted">
              {when(l.createdAt)}
              {l.readAt && ` · ${t('showcase.leads.handledAt', { date: when(l.readAt) })}`}
            </p>
          </div>
        </div>
        <div className="ms-auto flex min-w-0 max-w-full items-center gap-2">
          <button
            type="button"
            onClick={onMark}
            disabled={busy}
            className="inline-flex h-8 min-w-0 items-center justify-center rounded-full border border-border-default px-3 text-xs font-semibold text-foreground-secondary hover:bg-surface-secondary hover:text-foreground disabled:opacity-50 max-sm:h-11"
          >
            {marking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Truncate>{l.readAt ? t('showcase.leads.reopen') : t('showcase.leads.markHandled')}</Truncate>}
          </button>
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={open ? t('showcase.leads.hideDetails') : t('showcase.leads.showDetails')}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary max-sm:h-11 max-sm:w-11"
          >
            <ChevronDown className={`h-4 w-4 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {!open && l.message && <p className="mt-2 truncate text-sm text-foreground-secondary">{l.message}</p>}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.35, ease: EASE }}
            className="overflow-hidden"
          >
            {l.message && <p className="mt-3 whitespace-pre-wrap break-words rounded-2xl org-sand px-4 py-3 text-sm text-foreground">{l.message}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              {tel && (
                <a href={tel} className={chip}>
                  <Phone className="h-3.5 w-3.5 shrink-0" /> <Truncate>{l.phone!}</Truncate>
                </a>
              )}
              {wa && (
                <a href={wa} target="_blank" rel="noopener noreferrer" className={chip}>
                  <MessageCircle className="h-3.5 w-3.5 shrink-0" /> <Truncate>WhatsApp</Truncate>
                </a>
              )}
              {l.email && (
                <a href={`mailto:${l.email}`} className={chip}>
                  <Mail className="h-3.5 w-3.5 shrink-0" /> <Truncate><Ltr>{l.email}</Ltr></Truncate>
                </a>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  )
}
