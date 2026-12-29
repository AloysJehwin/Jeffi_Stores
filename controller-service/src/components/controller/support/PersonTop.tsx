'use client'

import { Fragment, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft, Bot, CheckCircle2, Clock, Filter, Hand, Hourglass, Link2, ListChecks, PanelRight, Undo2, UserRoundCheck, X } from 'lucide-react'
import { useIsMobile } from '@/hooks/useIsMobile'
import { ActionCorner } from '@/components/admin/kit/core'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { FormButton } from '@/components/admin/kit/form'
import { useWaStatus } from '@/components/admin/support/WaStatus'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import LanguagePicker from '@/components/chat/LanguagePicker'
import ClosableNote from '@/components/ui/ClosableNote'
import Ltr from '@/components/ui/Ltr'
import Select from '@/components/ui/Select'
import type { PersonDetail } from '@controller/lib/owner-support/inbox-types'
import { SUPPORT_STATUSES, type SupportChannel, type SupportStatus, type TenantOption } from '@controller/lib/owner-support/types'
import ReportIncident from './incidents/ReportIncident'
import PersonAssign, { type AssignBody } from './PersonAssign'
import TenantSearch from './TenantSearch'
import { channelText, statusText } from './text'

export type View = SupportChannel | 'all'

const AMBER = 'text-amber-700 dark:text-amber-400'
/** A WhatsApp reply window this close to its end is what a phone's status line says, as in admin's chat top. */
const ENDS_SOON_MS = 3 * 60 * 60_000
const MAIN = 'inline-flex h-control items-center gap-1 whitespace-nowrap rounded-lg bg-primary-500 px-3 text-xs font-semibold text-white hover:bg-primary-600'
const ROW = 'inline-flex h-control items-center gap-1.5 whitespace-nowrap rounded-lg border border-border-default px-2.5 text-xs font-medium text-foreground-secondary hover:bg-surface-secondary'
const MENU_SELECT = 'h-control px-2.5 rounded-lg border text-xs flex items-center gap-2 text-foreground-secondary border-border-default bg-surface hover:bg-surface-secondary focus:outline-none'

interface Props {
  person: PersonDetail
  me: string | null
  view: View
  onView: (v: View) => void
  channels: SupportChannel[]
  lang: string
  onLanguage: (lang: string) => void
  patch: (body: Record<string, unknown>) => void
  onClose: () => void
  infoOpen: boolean
  onToggleInfo?: () => void
  onOpenIncident?: (incidentId: string) => void
  metaError: string | null
}

/** The top of a chat with a store owner or a lead. On a phone: back, picture and name (which opens the details), one
 *  status line with what matters now, the main action (Take over, or Assign to me) and "…" with the rest. From md up
 *  the facts line stays and status, assignee, the workflow box and the channels keep their rows. A hand-over's reason
 *  is a note under it: two lines, "×" closes it on this device. */
export default function PersonTop({ person, me, view, onView, channels, lang, onLanguage, patch, onClose, infoOpen, onToggleInfo, onOpenIncident, metaError }: Props) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const ta = useTranslations('admin.customers')
  const phone = useIsMobile()
  const [linking, setLinking] = useState(false)

  const name = person.name || person.store || person.phone || person.email || t('support.unknownContact')
  const subline = [person.store && person.store !== name ? person.store : null, person.phone, person.email].filter(Boolean).join(' · ')
  const sublineParts = [person.store && person.store !== name ? <bdi key="s">{person.store}</bdi> : null, person.phone ? <Ltr key="p">{person.phone}</Ltr> : null, person.email ? <Ltr key="e">{person.email}</Ltr> : null].filter(Boolean)
  const assignee = person.assigneeId
    ? person.assigneeId === me
      ? t('support.you')
      : person.assigneeName ?? t('support.teammate')
    : person.assigneeRole
      ? t('teamWa.thread.teamName', { team: t(`roles.${person.assigneeRole}`) })
      : t('support.unassigned')
  const team = person.team
  const takenBy = team?.takenOverBy ? (team.takenOverBy === me ? t('support.you') : team.takenOverByName ?? t('support.teammate')) : null
  const unlinked = !!person.owner && !person.owner.tenantId
  // The pane shows their store when they have owner conversations, else the lead behind their Team chat.
  const infoLabel = person.owner
    ? t(infoOpen ? 'support.conversation.hideStoreInfo' : 'support.conversation.showStoreInfo')
    : t(infoOpen ? 'teamWa.thread.hideContact' : 'teamWa.thread.showContact')

  // The reply goes on the channel in view, else their usual one; on WhatsApp the 24-hour window limits it.
  const wa = (view !== 'all' ? view : person.replyChannel) === 'whatsapp' ? person.channels.find(c => c.channel === 'whatsapp') ?? null : null
  const w = useWaStatus(wa?.windowExpiresAt, ta)

  // What matters now, in one line: resolved, a workflow still runs it, nobody has it, the reply window gone or about
  // to go, else who has it.
  const closed = person.status === 'resolved'
  const automated = !!team && !team.takenOverAt
  const line = closed
    ? { text: statusText(t, 'resolved'), tone: 'text-foreground-muted', Icon: CheckCircle2 }
    : automated
      ? { text: t('support.views.automated'), tone: 'text-violet-600 dark:text-violet-400', Icon: Bot }
      : !person.assigneeId && !person.assigneeRole
        ? { text: assignee, tone: AMBER, Icon: Hourglass }
        : wa && !wa.windowOpen
          ? { text: ta('support.wa.templateOnly'), tone: 'text-foreground-muted', Icon: Clock }
          : wa?.windowExpiresAt && w.remainingMs < ENDS_SOON_MS
            ? { text: w.short, tone: AMBER, Icon: Clock }
            : { text: assignee, tone: 'text-emerald-600 dark:text-emerald-400', Icon: UserRoundCheck }

  const assign = (body: AssignBody) => patch(body)
  const main = automated ? (
    <button type="button" onClick={() => patch({ takeover: true })} className={MAIN}>
      <Hand className="h-3.5 w-3.5" aria-hidden /> {t('teamWa.thread.takeOver')}
    </button>
  ) : !closed && me && person.assigneeId !== me ? (
    <button type="button" onClick={() => patch({ assigneeId: me })} className={MAIN}>
      <UserRoundCheck className="h-3.5 w-3.5" aria-hidden /> {t('support.conversation.assignToMe')}
    </button>
  ) : undefined

  const linkRow = (
    <div className="flex max-w-sm items-start gap-1">
      <div className="min-w-0 flex-1">
        <p className="mb-1 text-[11px] text-foreground-muted">{t('support.conversation.notLinked')}</p>
        <TenantSearch onPick={(store: TenantOption) => void patch({ tenantId: store.id })} placeholder={t('support.conversation.linkPlaceholder')} autoFocus={phone} />
      </div>
      {phone && (
        <button type="button" onClick={() => setLinking(false)} aria-label={tc('actions.close')} className="relative hit-44 mt-5 flex h-control w-control shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary">
          <X className="h-4 w-4" aria-hidden />
        </button>
      )}
    </div>
  )

  return (
    <>
      <header className="shrink-0 space-y-2 border-b border-border-default bg-surface-elevated px-2 py-2 sm:px-3">
        <div className="flex items-center gap-x-2">
          <button type="button" onClick={onClose} aria-label={t('support.conversation.backToInbox')} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary max-md:relative max-md:hit-44 max-md:h-control max-md:w-control lg:hidden">
            <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
          </button>
          <button type="button" onClick={onToggleInfo} aria-pressed={infoOpen} aria-label={infoLabel} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-0.5 text-start hover:bg-surface-secondary">
            <WaAvatar name={name} colorKey={person.ownerId ?? person.key} size="sm" className="!h-9 !w-9" />
            <span className="min-w-0">
              <span dir="auto" title={name} className="block truncate text-sm font-semibold text-foreground">{name}</span>
              {phone ? (
                <span data-chat-status="" className={`flex min-w-0 items-center gap-1 text-[11px] font-medium ${line.tone}`}>
                  <line.Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{line.text}</span>
                </span>
              ) : (
                subline && <span title={subline} className="block truncate text-[11px] text-foreground-muted">{sublineParts.map((x, i) => <Fragment key={i}>{i > 0 && ' · '}{x}</Fragment>)}</span>
              )}
            </span>
          </button>
          <ActionCorner className="flex shrink-0 items-center gap-1.5" primary={phone ? main : undefined}>
            {phone && (
              <>
                <div data-fold-always="" className="relative">
                  <Select<SupportStatus>
                    value={person.status}
                    onChange={s => patch({ status: s })}
                    options={SUPPORT_STATUSES.map(s => ({ value: s, label: statusText(t, s) }))}
                    aria-label={t('support.conversation.status')}
                    className="w-full"
                    prefix={
                      <>
                        <ListChecks aria-hidden className="h-4 w-4 shrink-0 text-foreground-muted" />
                        <span className="shrink-0">{t('support.conversation.status')}</span>
                      </>
                    }
                    triggerClassName={MENU_SELECT}
                  />
                </div>
                {channels.length > 1 && (
                  <div data-fold-always="" className="relative">
                    <Select<View>
                      value={view}
                      onChange={onView}
                      options={[{ value: 'all' as View, label: t('support.views.all') }, ...channels.map(c => ({ value: c as View, label: channelText(t, c) }))]}
                      aria-label={t('support.inbox.filterChannel')}
                      className="w-full"
                      prefix={
                        <>
                          <Filter aria-hidden className="h-4 w-4 shrink-0 text-foreground-muted" />
                          <span className="shrink-0">{t('support.inbox.filterChannel')}</span>
                        </>
                      }
                      triggerClassName={MENU_SELECT}
                    />
                  </div>
                )}
                <PersonAssign person={person} me={me} assignee={assignee} onAssign={assign} />
                {team?.takenOverAt && (
                  <button type="button" onClick={() => patch({ takeover: false })} className={ROW}>
                    <Undo2 className="h-4 w-4" aria-hidden /> {t('teamWa.thread.handBack')}
                  </button>
                )}
                {onOpenIncident && <ReportIncident person={person} onOpen={onOpenIncident} />}
                {unlinked && (
                  <button type="button" onClick={() => setLinking(true)} className={ROW}>
                    <Link2 className="h-4 w-4" aria-hidden /> {t('support.conversation.linkPlaceholder')}
                  </button>
                )}
              </>
            )}
            <LanguagePicker value={lang} onChange={onLanguage} inMenu={phone} />
            {onToggleInfo && (
              <button
                type="button"
                onClick={onToggleInfo}
                aria-pressed={infoOpen}
                aria-label={infoLabel}
                className="flex h-control w-control shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary max-md:relative max-md:hit-44"
              >
                <PanelRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
              </button>
            )}
          </ActionCorner>
        </div>
        {unlinked && (!phone || linking) && linkRow}
        {!phone && (
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl<SupportStatus>
              ariaLabel={t('support.conversation.status')}
              value={person.status}
              onChange={s => void patch({ status: s })}
              options={SUPPORT_STATUSES.map(s => ({ value: s, label: statusText(t, s) }))}
            />
            <PersonAssign person={person} me={me} assignee={assignee} onAssign={assign} />
            {onOpenIncident && <ReportIncident person={person} onOpen={onOpenIncident} />}
          </div>
        )}
        {!phone && team && (
          <div className={`flex flex-wrap items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs ${team.takenOverAt ? 'bg-primary-500/10 text-foreground-secondary' : 'bg-surface-secondary text-foreground-muted'}`}>
            <span className="min-w-0 flex-1 break-words">
              {team.takenOverAt ? (takenBy ? t('teamWa.thread.takenOverBy', { name: takenBy }) : t('teamWa.thread.takenOver')) : t('teamWa.thread.withWorkflow')}
            </span>
            {team.takenOverAt ? (
              <FormButton type="button" variant="secondary" className="whitespace-nowrap" onClick={() => void patch({ takeover: false })}>
                <Undo2 className="me-1 h-3.5 w-3.5" aria-hidden /> {t('teamWa.thread.handBack')}
              </FormButton>
            ) : (
              <FormButton type="button" variant="secondary" className="whitespace-nowrap" onClick={() => void patch({ takeover: true })}>
                <Hand className="me-1 h-3.5 w-3.5" aria-hidden /> {t('teamWa.thread.takeOver')}
              </FormButton>
            )}
          </div>
        )}
        {!phone && channels.length > 1 && (
          <div className="-mx-2 overflow-x-auto px-2 sm:-mx-3 sm:px-3">
            <SegmentedControl<View>
              ariaLabel={t('support.inbox.filterChannel')}
              value={view}
              onChange={onView}
              options={[{ value: 'all', label: t('support.views.all') }, ...channels.map(c => ({ value: c, label: channelText(t, c) }))]}
            />
          </div>
        )}
        {metaError && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {metaError}
          </p>
        )}
      </header>
      {team?.handoffReason && (
        <div className="shrink-0 bg-surface-secondary px-2 pt-2 sm:px-3">
          <ClosableNote id={`team-handoff:${person.key}:${team.handoffAt ?? ''}`} tone="amber" icon={<Bot aria-hidden />}>
            {t('teamWa.thread.handoff', { reason: team.handoffReason })}
          </ClosableNote>
        </div>
      )}
    </>
  )
}
