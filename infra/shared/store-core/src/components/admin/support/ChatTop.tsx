'use client'

import type { ReactNode } from 'react'
import { ArrowLeft, Bot, Clock, Globe, Hourglass, Mail, MessageSquareText, MessageSquareX, PanelRight, Smartphone, Undo2, UserRoundCheck } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { useIsMobile } from '@/hooks/useIsMobile'
import { ActionCorner } from '@/components/admin/kit/core'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import LanguagePicker from '@/components/chat/LanguagePicker'
import PresenceBadge from '@/components/chat/PresenceBadge'
import { languageLabel, type SupportChannel, type SupportSession } from '@/lib/support/types'
import AssignMenu from './AssignMenu'
import { WaActiveDot, WaActivity, WaWindowChip, useWaStatus } from './WaStatus'

// i18n-keys: admin.customers.support.channel.*

export const CHANNEL_ICON: Record<SupportChannel, typeof Globe> = { web: Globe, app: Smartphone, whatsapp: MessageSquareText, email: Mail }

/** A WhatsApp reply window this close to its end is what a phone's status line says. */
export const ENDS_SOON_MS = 3 * 60 * 60_000

const AMBER = 'text-amber-700 dark:text-amber-400'

interface Props {
  session: SupportSession
  me: string | null
  lang: string | null
  onLanguage: (lang: string) => void
  canWrite: boolean
  busy: boolean
  onAct: (what: 'join' | 'handback' | 'close') => void
  onAssigned: (s: SupportSession) => void
  onBack?: () => void
  onToggleInfo?: () => void
  infoOpen?: boolean
  inCustomerPage?: boolean
}

/** The top of a support chat. On a phone: back, picture and name (which opens the details), one status line with what
 *  matters now, then "Join chat" and "…" (ActionCorner). The number, ticket and language go to the details. From md up
 *  the facts line stays and the actions stand in a row. */
export default function ChatTop({ session: s, me, lang, onLanguage, canWrite, busy, onAct, onAssigned, onBack, onToggleInfo, infoOpen = false, inCustomerPage }: Props) {
  const t = useTranslations('admin.customers')
  const phone = useIsMobile()
  const w = useWaStatus(s.waWindowExpiresAt, t)
  const closed = s.status === 'closed'
  const isWa = s.channel === 'whatsapp'
  const mine = s.handler === 'human' && s.assignedAdminId === me
  const someoneElse = s.handler === 'human' && !!s.assignedAdminId && s.assignedAdminId !== me
  const waiting = s.handler === 'human' && !mine && !s.adminName
  const present = !isWa && !!(s.customer.id || s.customerLastSeenAt)
  const handler = closed ? t('support.filter.closed') : s.handler === 'ai' ? t('support.conversation.assistantHandling') : mine ? t('support.conversation.youHandling') : s.adminName ? t('support.conversation.nameHandling', { name: s.adminName }) : t('support.conversation.waitingAgent')
  const HandlerIcon = s.handler === 'ai' ? Bot : UserRoundCheck
  const handlerTone = s.handler === 'ai' ? 'text-violet-600 dark:text-violet-400' : 'text-emerald-600 dark:text-emerald-400'

  // What matters now, in one line: closed, waiting for an agent, the reply window gone or about to go, else who has it.
  const line: { text: string; tone: string; Icon: typeof Bot | null } = closed
    ? { text: handler, tone: 'text-foreground-muted', Icon: null }
    : waiting
      ? { text: handler, tone: AMBER, Icon: Hourglass }
      : isWa && !w.open
        ? { text: w.short, tone: 'text-foreground-muted', Icon: Clock }
        : isWa && w.remainingMs < ENDS_SOON_MS
          ? { text: w.short, tone: AMBER, Icon: Clock }
          : { text: handler, tone: handlerTone, Icon: HandlerIcon }

  const avatar = (
    <span className="relative shrink-0">
      <WaAvatar name={s.customer.name} colorKey={s.customer.phone ?? s.customer.id ?? s.id} size="sm" className="h-9 w-9" />
      <span className="absolute -bottom-0.5 -end-0.5">
        {isWa && <WaActiveDot expiresAt={s.waWindowExpiresAt} />}
        {present && <PresenceBadge compact lastSeenAt={s.customerLastSeenAt} />}
      </span>
    </span>
  )
  const status = (
    <span data-chat-status="" className={`flex min-w-0 items-center gap-1 text-[11px] font-medium ${line.tone}`}>
      {line.Icon && <line.Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate">{line.text}</span>
    </span>
  )
  const ChannelIcon = CHANNEL_ICON[s.channel]
  const facts = (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-1.5">
        {inCustomerPage || !s.customer.id ? (
          <p className="truncate text-sm font-semibold text-foreground">{s.customer.name}</p>
        ) : (
          <a href={ap(`/admin/customers/${s.customer.id}/view`)} className="truncate text-sm font-semibold text-foreground hover:underline">
            {s.customer.name}
          </a>
        )}
        <span title={t(`support.channel.${s.channel}`)} className="shrink-0 text-foreground-muted">
          <ChannelIcon className="h-3.5 w-3.5" />
        </span>
        {s.ticket && <span className="shrink-0 font-mono text-[11px] text-foreground-muted">{s.ticket}</span>}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
        {isWa && (
          <>
            <span className="truncate text-[11px] text-foreground-muted">{s.customer.phone ?? 'WhatsApp'}</span>
            <WaActivity expiresAt={s.waWindowExpiresAt} />
          </>
        )}
        {present && <PresenceBadge lastSeenAt={s.customerLastSeenAt} />}
        <span className={`inline-flex min-w-0 max-w-full items-center gap-1 whitespace-nowrap text-[11px] font-medium ${handlerTone}`}>
          <HandlerIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{handler}</span>
        </span>
        {isWa && <WaWindowChip expiresAt={s.waWindowExpiresAt} />}
        {isWa && s.waProvider === 'meta' && <span title={t('support.conversation.ownNumberTitle')} className="inline-flex items-center whitespace-nowrap rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-medium text-primary-700 dark:bg-primary-900/20 dark:text-primary-300">{t('support.conversation.yourNumber')}</span>}
        {s.customerLang && s.customerLang !== lang && <span className="whitespace-nowrap text-[11px] text-foreground-muted">{t('support.conversation.writesIn', { language: languageLabel(s.customerLang) })}</span>}
      </div>
    </div>
  )

  let who: ReactNode
  if (phone && onToggleInfo)
    who = (
      <button type="button" onClick={onToggleInfo} aria-expanded={infoOpen} title={t('support.conversation.showPanel')} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-0.5 text-start hover:bg-surface-secondary">
        {avatar}
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-foreground">{s.customer.name}</span>
          {status}
          <span className="sr-only">{t('support.conversation.showPanel')}</span>
        </span>
      </button>
    )
  else
    who = (
      <div className="flex min-w-0 flex-1 items-center gap-2.5 px-1 md:basis-52">
        {avatar}
        {phone ? (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">{s.customer.name}</p>
            {status}
          </div>
        ) : (
          facts
        )}
      </div>
    )

  const join =
    !closed && canWrite && !mine ? (
      <button type="button" disabled={busy} onClick={() => onAct('join')} className="inline-flex h-control items-center gap-1 whitespace-nowrap rounded-lg bg-primary-500 px-3 text-xs font-semibold text-white hover:bg-primary-600 disabled:opacity-60 max-md:relative max-md:hit-44">
        <UserRoundCheck className="h-3.5 w-3.5" />
        {someoneElse ? t('support.conversation.takeOver') : t('support.conversation.join')}
      </button>
    ) : undefined

  return (
    <header className="flex shrink-0 items-center gap-2 border-b border-border-default bg-surface-elevated px-2 py-2 sm:px-3 md:flex-wrap md:gap-y-1.5">
      {onBack && (
        <button type="button" onClick={onBack} aria-label={t('support.conversation.back')} className="flex h-9 max-md:h-control w-9 max-md:w-control shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary max-md:relative max-md:hit-44 lg:hidden">
          <ArrowLeft className="h-5 w-5" />
        </button>
      )}
      {who}
      <ActionCorner className="flex shrink-0 items-center gap-1.5 md:max-w-full md:flex-wrap" primary={join}>
        <LanguagePicker value={lang} onChange={onLanguage} title={t('support.conversation.chatLanguage')} inMenu={phone} />
        {!closed && <AssignMenu session={s} me={me} canWrite={canWrite} onAssigned={onAssigned} inMenu={phone} />}
        {!closed && canWrite && s.handler === 'human' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onAct('handback')}
            title={t('support.conversation.handBack')}
            aria-label={t('support.conversation.handBack')}
            className="flex h-control w-control items-center justify-center rounded-lg border border-border-default text-foreground-secondary hover:bg-surface-secondary disabled:opacity-60 max-md:relative max-md:hit-44"
          >
            <Undo2 className="h-4 w-4" />
          </button>
        )}
        {!closed && canWrite && (
          <button type="button" disabled={busy} onClick={() => onAct('close')} className="inline-flex h-control items-center gap-1.5 whitespace-nowrap rounded-lg border border-border-default px-2.5 text-xs font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-60">
            <MessageSquareX aria-hidden className="h-4 w-4 md:hidden" />
            {t('support.conversation.close')}
          </button>
        )}
        {onToggleInfo && (
          <button
            type="button"
            onClick={onToggleInfo}
            aria-pressed={infoOpen}
            title={infoOpen ? t('support.conversation.hidePanel') : t('support.conversation.showPanel')}
            aria-label={infoOpen ? t('support.conversation.hidePanel') : t('support.conversation.showPanel')}
            className={`flex h-control w-control items-center justify-center rounded-full max-md:relative max-md:hit-44 ${infoOpen ? 'bg-primary-500/15 text-primary-700 dark:text-primary-300' : 'text-foreground-secondary hover:bg-surface-secondary'}`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        )}
      </ActionCorner>
    </header>
  )
}
