'use client'

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft, ChevronDown, Hand, Mail, MessageCircle, MessagesSquare, PanelRight, Undo2 } from 'lucide-react'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { FormButton } from '@/components/admin/kit/form'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import Popover from '@/components/ui/Popover'
import { JumpToLatest, OlderHistory } from '@/components/chat/OlderHistory'
import { useOlderHistory } from '@/components/chat/useOlderHistory'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { historyParams, prependOlder } from '@/lib/shared/chat-history'
import { CONTROLLER_ROLES, type ControllerRole } from '@/lib/controller-auth/roles'
import { INBOX_BASE, INBOX_CHANNELS, type PersonDetail, type PersonMessage, type PersonResponse, type TimelineResponse } from '@controller/lib/owner-support/inbox-types'
import { SUPPORT_STATUSES, type OwnerMessage, type SupportChannel, type SupportStatus, type TenantOption } from '@controller/lib/owner-support/types'
import { TEAM_WA_BASE } from '@controller/lib/team-whatsapp/types'
import OwnerMessageRow from './OwnerMessageRow'
import PersonComposer from './PersonComposer'
import TeamWaMessageRow from './TeamWaMessageRow'
import ReportIncident from './incidents/ReportIncident'
import TenantSearch from './TenantSearch'
import { channelText, responseError, statusText, type Translate } from './text'
import Ltr from '@/components/ui/Ltr'

export const CHANNEL_ICON = { whatsapp: MessageCircle, email: Mail, chat: MessagesSquare } as const
// Live refresh does the work; this only covers a missed event.
const POLL_MS = 30_000
const JSON_HDR = { 'content-type': 'application/json' }

type View = SupportChannel | 'all'
type Member = { id: string; name: string; role: string }

// i18n-keys: controller.console.roles.*
// i18n-keys: controller.console.support.person.number.*

const isTmp = (m: PersonMessage) => m.id.startsWith('tmp-')
const byTime = (a: PersonMessage, b: PersonMessage) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const timelineUrl = (id: string, cursor: string | null, view: View) => `${INBOX_BASE}/${id}/messages?${historyParams(cursor)}${view === 'all' ? '' : `&channel=${view}`}`

/** A refresh's newest page into what is held: replaced by id, new ones added, a send in flight kept last. */
function mergeThread(held: PersonMessage[], page: PersonMessage[]): PersonMessage[] {
  const ids = new Set(page.map(m => m.id))
  const kept = held.filter(m => !ids.has(m.id))
  return [...[...kept.filter(m => !isTmp(m)), ...page].sort(byTime), ...kept.filter(isTmp)]
}

/** The channel of a message in the All view; WhatsApp also names the number. */
function Mark({ t, m }: { t: Translate; m: PersonMessage }) {
  const Icon = CHANNEL_ICON[m.channel]
  const label = m.number ? `${channelText(t, m.channel)} · ${t(`support.person.number.${m.number}`)}` : channelText(t, m.channel)
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex shrink-0">
      <Icon className="h-3 w-3" aria-hidden />
    </span>
  )
}

const theirs = (m: PersonMessage) => (m.owner ? m.owner.sender === 'owner' : m.team?.direction === 'in')

/** One person in Support: every conversation of theirs as one timeline, a switch per channel, status, assignment,
 *  take over, and the reply box. `id` is any conversation of theirs; a new `sent` says a message went out to them from
 *  elsewhere on the page. */
export default function PersonThread({
  id,
  sent = 0,
  me,
  meName,
  onChange,
  onClose,
  infoOpen = false,
  onToggleInfo,
  onOpenIncident,
}: {
  id: string
  sent?: number
  me: string | null
  meName: string | null
  onChange: (p: PersonDetail) => void
  onClose: () => void
  infoOpen?: boolean
  onToggleInfo?: () => void
  /** Shows "Report as an incident"; opens the incident it went into. */
  onOpenIncident?: (incidentId: string) => void
}) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [person, setPerson] = useState<PersonDetail | null>(null)
  const [view, setView] = useState<View>('all')
  const [shown, setShown] = useState<View | null>(null)
  const [messages, setMessages] = useState<PersonMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [metaError, setMetaError] = useState<string | null>(null)
  const [retryError, setRetryError] = useState<Record<string, string>>({})
  const [assignOpen, setAssignOpen] = useState(false)
  const [members, setMembers] = useState<Member[] | null>(null)
  const assignBtn = useRef<HTMLButtonElement>(null)
  const threadRef = useRef<HTMLDivElement>(null)
  const held = useRef(messages)
  held.current = messages
  const viewRef = useRef(view)
  viewRef.current = view
  // Sends in flight: a refresh waits for them.
  const busy = useRef(0)
  const reading = useRef(false)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const load = useCallback(async () => {
    if (busy.current) return
    const v = viewRef.current
    const [pr, mr] = await Promise.all([fetch(`${INBOX_BASE}/${id}`).catch(() => null), fetch(timelineUrl(id, null, v)).catch(() => null)])
    if (busy.current || v !== viewRef.current) return
    if (!pr?.ok || !mr?.ok) {
      const bad = !pr?.ok ? pr : mr
      setLoadError(bad ? await responseError(t, bad) : t('support.conversation.loadError'))
      return
    }
    const { person: p } = (await pr.json()) as PersonResponse
    const page = (await mr.json()) as TimelineResponse
    setLoadError(null)
    setPerson(p)
    // The newest page: one that reaches what is held keeps the older pages already loaded; a gap starts over.
    const joins = page.messages.some(m => held.current.some(x => x.id === m.id))
    setMessages(prev => (joins ? mergeThread(prev, page.messages) : page.messages))
    if (!joins) setHasMore(page.hasMore)
    setShown(v)
    onChangeRef.current(p)
    // Open means read. The person's GET read their owner conversations; Team chats are read here (needs support:write,
    // so a refusal is not asked again).
    if (p.unread > 0 && !reading.current) {
      reading.current = true
      void fetch(`${INBOX_BASE}/${id}`, { method: 'PATCH', headers: JSON_HDR, body: JSON.stringify({ read: true }) })
        .then(r => {
          if (r.ok) reading.current = false
        })
        .catch(() => null)
    }
  }, [id, t])

  // A channel shows its own page from the start.
  useEffect(() => {
    held.current = []
    setMessages([])
    setHasMore(false)
    void load()
  }, [load, view])

  const seen = useRef(sent)
  useEffect(() => {
    if (seen.current === sent) return
    seen.current = sent
    void load()
  }, [sent, load])

  useLiveRefresh(() => void load())
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') void load()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [load])

  const loadOlder = useCallback(async () => {
    const first = held.current.find(m => !isTmp(m))
    if (!first) return false
    const v = viewRef.current
    const r = await fetch(timelineUrl(id, first.id, v))
    if (!r.ok) throw new Error(await responseError(t, r))
    const d = (await r.json()) as TimelineResponse
    if (v !== viewRef.current) return false
    setMessages(prev => prependOlder(prev, d.messages, m => m.id))
    setHasMore(d.hasMore)
    return d.messages.length > 0
  }, [id, t])

  const ready = !!person && shown === view
  const history = useOlderHistory({ scrollRef: threadRef, firstKey: messages[0]?.id ?? null, hasMore, loadOlder, enabled: ready, resetKey: `${id}:${view}` })
  // New messages follow you only at the bottom (your own send always); older pages keep your place.
  const newest = messages.at(-1)
  useLayoutEffect(() => {
    if (threadRef.current && (history.atBottom || (newest && isTmp(newest)))) history.toBottom()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest?.id, ready])

  const patch = async (body: Record<string, unknown>) => {
    setMetaError(null)
    const r = await fetch(`${INBOX_BASE}/${id}`, { method: 'PATCH', headers: JSON_HDR, body: JSON.stringify(body) }).catch(() => null)
    if (!r?.ok) {
      setMetaError(r ? await responseError(t, r) : t('support.conversation.saveError'))
      return
    }
    const { person: p } = (await r.json()) as PersonResponse
    setPerson(p)
    onChange(p)
  }

  const toggleAssign = async () => {
    const open = !assignOpen
    setAssignOpen(open)
    if (open && !members) {
      const r = await fetch(`${TEAM_WA_BASE}/members`).catch(() => null)
      setMembers(r?.ok ? (((await r.json()) as { members?: Member[] }).members ?? []) : [])
    }
  }
  const assign = (body: { assigneeRole?: ControllerRole | null; assigneeId?: string | null }) => {
    setAssignOpen(false)
    void patch(body)
  }

  const setOwner = (messageId: string, owner: OwnerMessage) => setMessages(prev => prev.map(x => (x.id === messageId ? { ...x, owner } : x)))
  const retry = async (m: OwnerMessage) => {
    setRetryError(p => ({ ...p, [m.id]: '' }))
    const again: OwnerMessage = { ...m, status: 'sending', error: null }
    setOwner(m.id, again)
    const r = await fetch(`/api/admin/ecom/support/conversations/${m.conversationId}/messages/${m.id}/retry`, { method: 'POST' }).catch(() => null)
    if (!r?.ok) {
      const why = r ? t('support.conversation.retryFailed', { reason: await responseError(t, r) }) : t('support.conversation.retryOffline')
      setOwner(m.id, m)
      setRetryError(p => ({ ...p, [m.id]: why }))
      return
    }
    const d = (await r.json()) as { message: OwnerMessage }
    setOwner(m.id, d.message)
    void load()
  }

  const onPending = useCallback((m: PersonMessage) => {
    busy.current += 1
    setMessages(prev => [...prev, m])
  }, [])
  const onSettled = useCallback(
    (tempId: string | null, m: PersonMessage | null, p?: PersonDetail) => {
      if (tempId) busy.current = Math.max(0, busy.current - 1)
      setMessages(prev => {
        const rest = tempId ? prev.filter(x => x.id !== tempId) : prev
        return m ? mergeThread(rest, [m]) : rest
      })
      if (p) {
        setPerson(p)
        onChangeRef.current(p)
      }
      if (m) void load()
    },
    [load]
  )

  if (!person) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col">
        <div className="border-b border-border-default bg-surface-elevated p-2 lg:hidden">
          <button type="button" onClick={onClose} className="inline-flex h-9 items-center gap-1 whitespace-nowrap px-2 text-xs text-foreground-muted max-md:h-11">
            <ArrowLeft className="h-4 w-4" aria-hidden /> {t('support.inboxBack')}
          </button>
        </div>
        <p className={`m-auto p-6 text-sm ${loadError ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`} role={loadError ? 'alert' : undefined}>
          {loadError ?? tc('status.loading')}
        </p>
      </div>
    )
  }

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
  const channels = INBOX_CHANNELS.filter(c => person.channels.some(s => s.channel === c))
  const lastInbound = [...messages].reverse().find(theirs)
  const lastText = lastInbound ? lastInbound.owner?.body ?? lastInbound.team?.body ?? null : null
  // The pane shows their store when they have owner conversations, else the lead behind their Team chat.
  const infoLabel = person.owner
    ? t(infoOpen ? 'support.conversation.hideStoreInfo' : 'support.conversation.showStoreInfo')
    : t(infoOpen ? 'teamWa.thread.hideContact' : 'teamWa.thread.showContact')

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-surface-secondary">
      <header className="shrink-0 space-y-2 border-b border-border-default bg-surface-elevated px-2 py-2 sm:px-3">
        <div className="flex items-center gap-x-2">
          <button type="button" onClick={onClose} aria-label={t('support.conversation.backToInbox')} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary max-md:h-11 max-md:w-11 lg:hidden">
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
          <button type="button" onClick={onToggleInfo} aria-pressed={infoOpen} aria-label={infoLabel} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-0.5 text-start hover:bg-surface-secondary">
            <WaAvatar name={name} colorKey={person.ownerId ?? person.key} size="sm" className="!h-9 !w-9" />
            <span className="min-w-0">
              <span dir="auto" title={name} className="block truncate text-sm font-semibold text-foreground">{name}</span>
              {subline && <span title={subline} className="block truncate text-[11px] text-foreground-muted">{sublineParts.map((x, i) => <Fragment key={i}>{i > 0 && ' · '}{x}</Fragment>)}</span>}
            </span>
          </button>
          {onToggleInfo && (
            <button
              type="button"
              onClick={onToggleInfo}
              aria-pressed={infoOpen}
              aria-label={infoLabel}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary max-md:h-11 max-md:w-11"
            >
              <PanelRight className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
        {person.owner && !person.owner.tenantId && (
          <div className="max-w-sm">
            <p className="mb-1 text-[11px] text-foreground-muted">{t('support.conversation.notLinked')}</p>
            <TenantSearch onPick={(store: TenantOption) => void patch({ tenantId: store.id })} placeholder={t('support.conversation.linkPlaceholder')} />
          </div>
        )}
        {team?.handoffReason && <p className="break-words text-[11px] text-foreground-muted">{t('teamWa.thread.handoff', { reason: team.handoffReason })}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<SupportStatus>
            ariaLabel={t('support.conversation.status')}
            value={person.status}
            onChange={s => void patch({ status: s })}
            options={SUPPORT_STATUSES.map(s => ({ value: s, label: statusText(t, s) }))}
          />
          <div className="relative min-w-0 max-w-full">
            <button
              ref={assignBtn}
              type="button"
              aria-haspopup="menu"
              aria-expanded={assignOpen}
              onClick={() => void toggleAssign()}
              className="h-control inline-flex min-w-0 max-w-full items-center gap-1 whitespace-nowrap rounded-lg border border-border-default bg-surface-elevated px-2.5 text-xs text-foreground-secondary hover:text-foreground"
            >
              <span className="truncate" title={assignee}>{t.rich('support.conversation.assignee', { name: assignee, b: chunks => <span className="font-medium text-foreground">{chunks}</span> })}</span> <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
            </button>
            <Popover as="ul" open={assignOpen} anchor={assignBtn} placement="bottom-start" onDismiss={() => setAssignOpen(false)} role="menu" className="max-h-80 w-max min-w-44 max-w-[18rem] overflow-y-auto break-words rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
              {me && (
                <li role="none">
                  <button type="button" role="menuitem" onClick={() => assign({ assigneeId: me })} className="w-full px-3 py-1.5 text-start text-xs hover:bg-surface-secondary max-md:min-h-11">
                    {t('support.conversation.assignToMe')}
                  </button>
                </li>
              )}
              {/* A team takes only Team chats; owner conversations go to a person. */}
              {team && (
                <>
                  <li role="presentation" className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('teamWa.thread.teams')}</li>
                  {CONTROLLER_ROLES.map(role => (
                    <li key={role} role="none">
                      <button type="button" role="menuitem" aria-checked={person.assigneeRole === role && !person.assigneeId} onClick={() => assign({ assigneeRole: role, assigneeId: null })} className="w-full px-3 py-1.5 text-start text-xs hover:bg-surface-secondary max-md:min-h-11">
                        {t(`roles.${role}`)}
                      </button>
                    </li>
                  ))}
                </>
              )}
              <li role="presentation" className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('teamWa.thread.members')}</li>
              {members === null && <li className="px-3 py-1.5 text-xs text-foreground-muted">{tc('status.loading')}</li>}
              {members?.filter(m => m.id !== me).map(m => (
                <li key={m.id} role="none">
                  <button type="button" role="menuitem" onClick={() => assign({ assigneeId: m.id })} className="w-full px-3 py-1.5 text-start text-xs hover:bg-surface-secondary max-md:min-h-11">
                    {m.name}
                  </button>
                </li>
              ))}
              <li role="none">
                <button type="button" role="menuitem" onClick={() => assign({ assigneeRole: null, assigneeId: null })} className="w-full px-3 py-1.5 text-start text-xs hover:bg-surface-secondary max-md:min-h-11">
                  {t('support.unassigned')}
                </button>
              </li>
            </Popover>
          </div>
          {onOpenIncident && <ReportIncident person={person} onOpen={onOpenIncident} />}
        </div>
        {team && (
          <div className={`flex flex-wrap items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs ${team.takenOverAt ? 'bg-primary-500/10 text-foreground-secondary' : 'bg-surface-secondary text-foreground-muted'}`}>
            <span className="min-w-0 flex-1 break-words">
              {team.takenOverAt ? (takenBy ? t('teamWa.thread.takenOverBy', { name: takenBy }) : t('teamWa.thread.takenOver')) : t('teamWa.thread.withWorkflow')}
            </span>
            {team.takenOverAt ? (
              <FormButton type="button" variant="secondary" className="whitespace-nowrap max-md:h-control" onClick={() => void patch({ takeover: false })}>
                <Undo2 className="me-1 h-3.5 w-3.5" aria-hidden /> {t('teamWa.thread.handBack')}
              </FormButton>
            ) : (
              <FormButton type="button" variant="secondary" className="whitespace-nowrap max-md:h-control" onClick={() => void patch({ takeover: true })}>
                <Hand className="me-1 h-3.5 w-3.5" aria-hidden /> {t('teamWa.thread.takeOver')}
              </FormButton>
            )}
          </div>
        )}
        {channels.length > 1 && (
          <div className="-mx-2 overflow-x-auto px-2 sm:-mx-3 sm:px-3">
            <SegmentedControl<View>
              ariaLabel={t('support.inbox.filterChannel')}
              value={view}
              onChange={setView}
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

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={threadRef} aria-label={t('support.conversation.messages')} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2 py-3 sm:px-4">
          {loadError && (
            <p role="alert" className="py-2 text-center text-xs text-red-600 dark:text-red-400">
              {loadError}
            </p>
          )}
          {!ready && !loadError && <p className="py-8 text-center text-xs text-foreground-muted">{tc('status.loading')}</p>}
          {ready && <OlderHistory {...history} hasMore={hasMore} />}
          {ready && messages.length === 0 && <p className="py-8 text-center text-xs text-foreground-muted">{t('support.conversation.empty')}</p>}
          {ready &&
            messages.map(m => {
              // A note went nowhere, so it names no channel.
              const mark = view === 'all' && (m.owner ?? m.team)?.kind !== 'note' ? <Mark t={t} m={m} /> : undefined
              if (m.owner) return <OwnerMessageRow key={m.id} m={m.owner} me={me} mark={mark} retryError={retryError[m.id] || undefined} onRetry={retry} />
              return m.team ? <TeamWaMessageRow key={m.id} m={m.team} me={me} mark={mark} /> : null
            })}
        </div>
        <JumpToLatest show={!history.atBottom} onClick={() => history.toBottom(true)} />
      </div>

      <PersonComposer person={person} view={view} me={me} meName={meName} lastInbound={lastText} onPending={onPending} onSettled={onSettled} />
    </div>
  )
}
