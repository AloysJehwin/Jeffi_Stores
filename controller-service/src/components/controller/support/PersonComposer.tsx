'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowLeft, ChevronDown, Languages, LayoutTemplate, Paperclip, Sparkles } from 'lucide-react'
import { languageName } from '@/components/chat/format'
import AIEnrichButton, { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { FormButton, TextArea } from '@/components/admin/kit/form'
import Popover from '@/components/ui/Popover'
import Toggle from '@/components/ui/Toggle'
import TemplatePicker from '@/components/admin/support/TemplatePicker'
import { asksConsent, INBOX_BASE, SUPPORT_REPLY, type PersonDetail, type PersonMessage, type ReplyResponse } from '@controller/lib/owner-support/inbox-types'
import { MAX_BODY, type CannedReply, type OwnerMessage, type SupportChannel } from '@controller/lib/owner-support/types'
import { TEAM_WA_BASE, type TeamWaMessage } from '@controller/lib/team-whatsapp/types'
import { channelText, refusalText, responseError, templatesSource, templateUnavailable } from './text'

type Mode = 'message' | 'note'
const JSON_HDR = { 'content-type': 'application/json' }
const NO_REACH: Record<SupportChannel, string> = { chat: 'no_owner', email: 'no_email', whatsapp: 'no_phone' }
// i18n-keys: controller.console.support.composer.fromNumber.*

const small = 'inline-flex max-md:min-h-control items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium text-primary-600 hover:bg-surface-secondary dark:text-primary-400'

/** The reply box of one person: a reply on the chosen channel or a note. On WhatsApp: approved templates, and outside
 *  the 24-hour window the template form, with Support's own words (the support/reply template) first. A lead with no
 *  agreement on file gets the same form, and a member confirms they agreed before it sends. */
export default function PersonComposer({
  person,
  view,
  me,
  meName,
  lastInbound,
  lang = 'en',
  theirLang = lang,
  onPending,
  onSettled,
}: {
  person: PersonDetail
  /** The channel the switch shows: the reply goes there; in All to the channel of their last message, or staff's pick. */
  view: SupportChannel | 'all'
  me: string | null
  meName: string | null
  /** Their last message, for the AI's context. */
  lastInbound: string | null
  /** The member's chat language and the one they write in: a reply can be turned into theirs before it goes. */
  lang?: string
  theirLang?: string
  onPending: (m: PersonMessage) => void
  /** A send settled: the message (null when it failed) and the person as the server now sees them. */
  onSettled: (tempId: string | null, message: PersonMessage | null, person?: PersonDetail) => void
}) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const locale = useLocale()
  const [mode, setMode] = useState<Mode>('message')
  const [text, setText] = useState('')
  const [aiDrafted, setAiDrafted] = useState(false)
  const [picked, setPicked] = useState<SupportChannel | null>(null)
  const [templatesOn, setTemplatesOn] = useState(false)
  // The person a member confirmed the agreement of: another person starts unconfirmed.
  const [agreedFor, setAgreedFor] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const [translating, setTranslating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [routeOpen, setRouteOpen] = useState(false)
  const [cannedOpen, setCannedOpen] = useState(false)
  const [canned, setCanned] = useState<CannedReply[] | null>(null)
  const [cannedQ, setCannedQ] = useState('')
  const composeBox = useRef<HTMLDivElement>(null)
  const routeBtn = useRef<HTMLButtonElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const tmp = useRef(0)

  const asks = asksConsent(person)
  const choices = person.channels.filter(c => c.reachable || c === asks).map(c => c.channel)
  // With nowhere to send, the channel they wrote on says why.
  const target: SupportChannel | null =
    view !== 'all' ? view : picked && choices.includes(picked) ? picked : person.replyChannel ?? choices[0] ?? person.channels[0]?.channel ?? null
  const state = target ? person.channels.find(c => c.channel === target) ?? null : null
  const confirming = !!asks && state === asks
  const agreed = confirming && agreedFor === person.id
  const canMessage = !!state?.reachable || agreed
  const refusal = mode === 'message' && target && !canMessage && !confirming ? state?.refusal ?? NO_REACH[target] : null
  const wa = target === 'whatsapp' && (state?.reachable || confirming) ? state : null
  const windowClosed = !!wa && !wa.windowOpen
  const showTemplates = mode === 'message' && !!wa && (windowClosed || templatesOn)
  const canAttach = mode === 'message' && !!wa && wa.number === 'team' && !!person.team && wa.windowOpen

  const edit = (v: string) => {
    setText(v)
    if (!v) setAiDrafted(false)
  }

  const optimistic = (kind: Mode, body: string, channel: SupportChannel, ai: boolean, file?: File): PersonMessage => {
    const id = `tmp-${++tmp.current}`
    const at = new Date().toISOString()
    const owner: OwnerMessage = {
      id,
      conversationId: person.owner?.id ?? person.id,
      sender: 'admin',
      kind,
      channel,
      body,
      authorId: me,
      authorName: meName,
      status: kind === 'note' ? 'internal' : 'sending',
      error: null,
      aiDrafted: ai,
      viaTemplate: false,
      attachments: file ? [{ name: file.name, mime: file.type || null, size: file.size }] : [],
      createdAt: at,
    }
    return { id, at, channel, number: channel === 'whatsapp' ? state?.number ?? null : null, owner }
  }

  // A note needs a channel only to know which conversation keeps it.
  const post = async (kind: Mode, body: string, ai: boolean): Promise<boolean> => {
    const channel = kind === 'note' ? target ?? person.replyChannel ?? person.channels[0]?.channel ?? 'chat' : target
    if (!channel) return false
    const temp = optimistic(kind, body, channel, ai)
    onPending(temp)
    const r = await fetch(`${INBOX_BASE}/${person.id}/messages`, { method: 'POST', headers: JSON_HDR, body: JSON.stringify({ channel, body, kind, ...(ai ? { aiDrafted: true } : {}), ...(agreed && kind === 'message' ? { consent: true } : {}) }) }).catch(() => null)
    if (!r?.ok) {
      onSettled(temp.id, null)
      setError(r ? await responseError(t, r) : t('support.conversation.sendError'))
      return false
    }
    const d = (await r.json()) as ReplyResponse
    onSettled(temp.id, d.message, d.person)
    return true
  }

  const send = async () => {
    const body = text.trim()
    if (!body || sending || (mode === 'message' && !canMessage)) return
    const kind = mode
    const wasAi = aiDrafted && kind === 'message'
    setSending(true)
    setError(null)
    setText('')
    setAiDrafted(false)
    const ok = await post(kind, body, wasAi)
    setSending(false)
    if (!ok) {
      // Anything typed meanwhile wins.
      setText(prev => prev || body)
      setAiDrafted(wasAi)
    }
  }

  const sendTemplate = async (slug: string, variables: Record<string, string>) => {
    setError(null)
    const r = await fetch(`${INBOX_BASE}/${person.id}/template`, { method: 'POST', headers: JSON_HDR, body: JSON.stringify({ slug, variables, ...(agreed ? { consent: true } : {}) }) }).catch(() => null)
    if (!r?.ok) {
      setError(r ? await responseError(t, r) : t('support.conversation.sendError'))
      return false
    }
    const d = (await r.json()) as ReplyResponse
    onSettled(null, d.message, d.person)
    setTemplatesOn(false)
    return true
  }

  const attach = async (file: File | undefined) => {
    if (!file || sending || !person.team) return
    const caption = text.trim()
    const temp = optimistic('message', caption, 'whatsapp', false, file)
    setSending(true)
    setError(null)
    setText('')
    onPending(temp)
    const form = new FormData()
    form.set('file', file)
    if (caption) form.set('caption', caption)
    const r = await fetch(`${TEAM_WA_BASE}/conversations/${person.team.id}/media`, { method: 'POST', body: form }).catch(() => null)
    if (fileInput.current) fileInput.current.value = ''
    setSending(false)
    if (!r?.ok) {
      onSettled(temp.id, null)
      setText(prev => prev || caption)
      setError(r ? await responseError(t, r) : t('support.conversation.sendError'))
      return
    }
    const d = (await r.json()) as { message: TeamWaMessage }
    onSettled(temp.id, { id: d.message.id, at: d.message.createdAt, channel: 'whatsapp', number: 'team', team: d.message })
  }

  const draft = async () => {
    if (!person.owner) return
    setDrafting(true)
    setError(null)
    const r = await fetch(`/api/admin/ecom/support/conversations/${person.owner.id}/draft`, { method: 'POST' }).catch(() => null)
    setDrafting(false)
    if (!r?.ok) {
      setError(r ? await responseError(t, r) : t('support.conversation.draftError'))
      return
    }
    const d = (await r.json()) as { text: string }
    setMode('message')
    setText(d.text)
    setAiDrafted(!!d.text)
  }

  const translate = async () => {
    setTranslating(true)
    setError(null)
    const r = await fetch(`${INBOX_BASE}/${person.id}/translate`, { method: 'POST', headers: JSON_HDR, body: JSON.stringify({ lang: theirLang, text: text.trim() }) }).catch(() => null)
    setTranslating(false)
    const d = r?.ok ? ((await r.json().catch(() => null)) as { text?: string } | null) : null
    if (d?.text) setText(d.text)
    else setError(t('support.conversation.translateFailed'))
  }

  const toggleCanned = async () => {
    const open = !cannedOpen
    setCannedOpen(open)
    if (open && !canned) {
      const r = await fetch('/api/admin/ecom/support/canned').catch(() => null)
      setCanned(r?.ok ? ((await r.json()).replies ?? []) : [])
    }
  }
  const insert = (c: CannedReply) => {
    setText(prev => (prev.trim() ? `${prev.replace(/\s+$/, '')}\n${c.body}` : c.body))
    setCannedOpen(false)
    setCannedQ('')
  }
  const shownCanned = (canned ?? []).filter(c => c.title.toLowerCase().includes(cannedQ.trim().toLowerCase()))
  const label = mode === 'note' ? t('support.conversation.internalNote') : t('support.conversation.reply')

  const field = (
    <div ref={composeBox} className="relative">
      <Popover open={cannedOpen} anchor={composeBox} placement="top-start" sameWidth onDismiss={() => setCannedOpen(false)} className="max-w-sm rounded-lg border border-border-default bg-surface-elevated shadow-lg">
        <input
          autoFocus
          value={cannedQ}
          onChange={e => setCannedQ(e.target.value)}
          onKeyDown={e => e.key === 'Escape' && setCannedOpen(false)}
          aria-label={t('support.conversation.filterCanned')}
          placeholder={t('support.conversation.filterCanned')}
          className="h-9 max-md:h-control w-full rounded-t-lg border-b border-border-default bg-surface px-3 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none"
        />
        <ul className="max-h-56 overflow-y-auto">
          {canned === null && <li className="px-3 py-2 text-xs text-foreground-muted">{tc('status.loading')}</li>}
          {canned !== null && shownCanned.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">{t('support.conversation.noCanned')}</li>}
          {shownCanned.map(c => (
            <li key={c.id}>
              <button type="button" onClick={() => insert(c)} className="w-full break-words px-3 py-2 max-md:min-h-control text-start text-sm text-foreground hover:bg-surface-secondary">
                {c.title}
              </button>
            </li>
          ))}
        </ul>
      </Popover>
      <AIEnrichButton
        fieldLabel={label}
        value={text}
        onChange={edit}
        scope="settings:write"
        endpoint={controllerEnrichEndpoint('support')}
        format="plain"
        multiline
        write
        maxLength={MAX_BODY}
        context={`${mode === 'note' ? 'An internal note on' : 'A reply from the Jeffi Stores support team in'} a support conversation${target ? ` on the ${target} channel` : ''} with a store owner or lead. Their last message: ${lastInbound?.slice(0, 600) ?? '(none)'}`}
      >
        <TextArea
          dir="auto"
          aria-label={label}
          value={text}
          maxLength={MAX_BODY}
          rows={3}
          placeholder={mode === 'note' ? t('support.conversation.writeNote') : t('support.conversation.writeReply')}
          onChange={e => edit(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              void send()
            }
          }}
        />
      </AIEnrichButton>
    </div>
  )

  const tools = (withTemplates: boolean) => (
    <>
      {person.owner && (
        <FormButton type="button" variant="secondary" className="whitespace-nowrap max-md:h-control" pending={drafting} pendingLabel={t('support.conversation.drafting')} onClick={draft}>
          <Sparkles className="me-1 h-3.5 w-3.5" aria-hidden /> {t('support.conversation.aiDraft')}
        </FormButton>
      )}
      {mode === 'message' && theirLang !== lang && text.trim() && (
        <FormButton type="button" variant="secondary" className="whitespace-nowrap max-md:h-control" pending={translating} onClick={translate}>
          <Languages className="me-1 h-3.5 w-3.5" aria-hidden /> {t('support.conversation.translateReply', { language: languageName(theirLang, locale) })}
        </FormButton>
      )}
      <FormButton type="button" variant="secondary" className="whitespace-nowrap max-md:h-control" aria-expanded={cannedOpen} onClick={toggleCanned}>
        {t('support.cannedReplies')}
      </FormButton>
      {withTemplates && (
        <FormButton type="button" variant="secondary" className="whitespace-nowrap max-md:h-control" aria-pressed={templatesOn} onClick={() => setTemplatesOn(true)}>
          <LayoutTemplate className="me-1 h-3.5 w-3.5" aria-hidden /> {t('support.composer.templates')}
        </FormButton>
      )}
      {mode === 'message' && wa?.number === 'team' && person.team && (
        <>
          <input ref={fileInput} type="file" className="hidden" aria-hidden tabIndex={-1} onChange={e => void attach(e.target.files?.[0])} />
          <FormButton type="button" variant="secondary" className="whitespace-nowrap max-md:h-control" disabled={!canAttach || sending} title={canAttach ? undefined : t('teamWa.thread.attachClosed')} onClick={() => fileInput.current?.click()}>
            <Paperclip className="me-1 h-3.5 w-3.5" aria-hidden /> {t('teamWa.thread.attach')}
          </FormButton>
        </>
      )}
      {text.length > MAX_BODY - 400 && (
        <span className={`text-[11px] tabular-nums ${text.length >= MAX_BODY ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>
          {text.length}/{MAX_BODY}
        </span>
      )}
    </>
  )

  return (
    <footer className="shrink-0 space-y-2 border-t border-border-default bg-surface-elevated p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-3">
      {refusal && (
        <div role="status" className="break-words rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300">
          {refusalText(t, refusal)}
          {refusal === 'no_number' && (
            <Link href="/providers/numbers#team" className="ms-1 font-medium text-primary-600 hover:underline dark:text-primary-400">
              {t('teamWa.inbox.bindNumber')}
            </Link>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl<Mode>
          ariaLabel={t('support.conversation.messageType')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'message', label: t('support.conversation.reply') },
            { value: 'note', label: t('support.conversation.internalNote') },
          ]}
        />
        {mode === 'note' ? (
          <p className="min-w-0 break-words text-[11px] text-foreground-muted">{t('support.conversation.notesOnly')}</p>
        ) : target && (view !== 'all' || choices.length) ? (
          <div className="flex min-w-0 items-center gap-1 text-[11px] text-foreground-muted">
            <span className="min-w-0 break-words">{t('support.composer.goesTo', { channel: channelText(t, target) })}</span>
            {view === 'all' && choices.length > 1 && (
              <>
                <button ref={routeBtn} type="button" aria-haspopup="menu" aria-expanded={routeOpen} title={t('support.composer.sendBy')} onClick={() => setRouteOpen(o => !o)} className={small}>
                  {t('support.composer.change')} <ChevronDown className="h-3 w-3" aria-hidden />
                </button>
                <Popover as="ul" open={routeOpen} anchor={routeBtn} placement="top-end" onDismiss={() => setRouteOpen(false)} role="menu" aria-label={t('support.composer.sendBy')} className="w-max min-w-36 rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
                  {choices.map(c => (
                    <li key={c} role="none">
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={c === target}
                        onClick={() => {
                          setPicked(c)
                          setRouteOpen(false)
                        }}
                        className={`w-full px-3 py-1.5 text-start text-xs max-md:min-h-11 hover:bg-surface-secondary ${c === target ? 'font-semibold text-foreground' : 'text-foreground-secondary'}`}
                      >
                        {channelText(t, c)}
                      </button>
                    </li>
                  ))}
                </Popover>
              </>
            )}
          </div>
        ) : (
          <p className="min-w-0 break-words text-[11px] text-foreground-muted">{t('support.composer.noChannel')}</p>
        )}
      </div>
      {wa && mode === 'message' && (
        <p className="break-words text-[11px] text-foreground-muted">
          {wa.number && <>{t(`support.composer.fromNumber.${wa.number}`)} · </>}
          {wa.windowOpen ? t('teamWa.thread.windowOpen') : t('teamWa.thread.windowClosed')}
        </p>
      )}

      {showTemplates && wa ? (
        <>
          {confirming && (
            <div>
              <Toggle checked={agreed} onChange={v => setAgreedFor(v ? person.id : null)} label={t('support.start.consent')} />
              <p className="mt-1 ps-12 text-xs text-foreground-muted">{t('support.start.consentHint')}</p>
            </div>
          )}
          {!windowClosed && (
            <button type="button" onClick={() => setTemplatesOn(false)} className={small}>
              <ArrowLeft className="h-3 w-3" aria-hidden /> {t('support.composer.writeMessage')}
            </button>
          )}
          <TemplatePicker
            key={`${person.id}:${wa.number}:${windowClosed}`}
            bare
            source={templatesSource(wa.number ?? 'ecom')}
            approvedOnly
            customerName={person.name}
            intro={windowClosed ? undefined : t('support.composer.templatesIntro')}
            unavailable={tpl => templateUnavailable(t, tpl, wa.marketing)}
            blocked={confirming && !agreed ? t('support.start.consentFirst') : null}
            onSend={sendTemplate}
            lead={
              windowClosed
                ? {
                    name: t('support.composer.supportReply'),
                    hint: t('support.composer.supportReplyHint'),
                    value: text,
                    field: (
                      <>
                        {field}
                        <div className="flex flex-wrap items-center gap-2">{tools(false)}</div>
                      </>
                    ),
                    previewSlug: SUPPORT_REPLY,
                    onSend: async () => {
                      await send()
                    },
                  }
                : undefined
            }
          />
          {error && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </>
      ) : (
        <>
          {field}
          {error && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {tools(mode === 'message' && !!wa)}
            <FormButton type="button" className="ms-auto whitespace-nowrap max-md:h-control" pending={sending} pendingLabel={t('support.conversation.sending')} disabled={!text.trim() || (mode === 'message' && !canMessage)} onClick={send}>
              {mode === 'note' ? t('support.conversation.addNote') : t('support.conversation.send')}
            </FormButton>
          </div>
        </>
      )}
    </footer>
  )
}
