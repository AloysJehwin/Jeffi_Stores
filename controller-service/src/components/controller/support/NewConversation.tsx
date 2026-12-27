'use client'

import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2, Mail, MessageCircle, MessagesSquare, Phone, Search } from 'lucide-react'
import { Badge, btnGhost } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, TextArea, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import TemplatePicker from '@/components/admin/support/TemplatePicker'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import Ltr from '@/components/ui/Ltr'
import Popover from '@/components/ui/Popover'
import Toggle from '@/components/ui/Toggle'
import type { ReplyRefusal, StartResponse, StartSearchResponse, StartTarget, WaNumber } from '@controller/lib/owner-support/inbox-types'
import { MAX_BODY } from '@controller/lib/owner-support/types'
import { channelText, refusalText, responseError, templateUnavailable, templatesSource } from './text'

const START_URL = '/api/admin/ecom/support/start'
const JSON_HDR = { 'content-type': 'application/json' }
const MAX_SUBJECT = 200
const SLOT = '\uE000'

type Channel = 'whatsapp' | 'email'
/** A known owner or lead, or a number typed in the search. */
type Target = StartTarget | { kind: 'phone'; phone: string }
type StartBody =
  | { to: { kind: 'owner' | 'lead'; id: string; consent?: true } | { kind: 'phone'; phone: string; name: null; consent: true }; channel: 'whatsapp'; template: { slug: string; variables: Record<string, string> } }
  | { to: { kind: 'owner'; id: string }; channel: 'email'; subject: string; body: string }

/** The text, trimmed, when it is a phone number: 8 to 15 digits once spaces, dashes, brackets and a leading + are gone. */
function typedPhone(q: string): string | null {
  const s = q.trim()
  return /^\d{8,15}$/.test(s.replace(/[\s()-]/g, '').replace(/^\+/, '')) ? s : null
}

const last10 = (s: string) => s.replace(/\D/g, '').slice(-10)
const keyOf = (x: Target) => (x.kind === 'phone' ? `phone:${x.phone}` : `${x.kind}:${x.id}`)
const waRefusal = (x: Target): ReplyRefusal | null => (x.kind === 'phone' ? null : x.whatsapp ? x.whatsapp.refusal : 'no_phone')
const canEmail = (x: Target) => x.kind === 'owner' && !!x.email
/** A typed number, or a lead whose agreement isn't on file: a member confirms it before the template goes out. */
const asksFirst = (x: Target) => x.kind === 'phone' || (x.kind === 'lead' && waRefusal(x) === 'no_consent')

/** New conversation in the Support inbox: find a known owner or lead (or type a number), then write first. */
export default function NewConversation({ open, onClose, onStarted }: { open: boolean; onClose: () => void; onStarted: (id: string) => void }) {
  const t = useTranslations('controller.console')
  // The form is the dialog's child: closing unmounts it, so every open starts clean.
  return (
    <Dialog open={open} onClose={onClose} title={t('support.start.title')} size="lg">
      <StartForm onClose={onClose} onStarted={onStarted} />
    </Dialog>
  )
}

function StartForm({ onClose, onStarted }: { onClose: () => void; onStarted: (id: string) => void }) {
  const t = useTranslations('controller.console')
  const [q, setQ] = useState('')
  const [back, setBack] = useState(false)
  const [target, setTarget] = useState<Target | null>(null)
  const [channel, setChannel] = useState<Channel>('whatsapp')
  const [consent, setConsent] = useState(false)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const searchId = useId()
  const subjectId = useId()
  const bodyId = useId()
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const choose = (x: Target) => {
    setTarget(x)
    setChannel(waRefusal(x) && canEmail(x) ? 'email' : 'whatsapp')
    setConsent(false)
    setError(null)
  }
  const change = () => {
    setTarget(null)
    setBack(true)
    setError(null)
  }
  const openExisting = (id: string) => {
    onStarted(id)
    onClose()
  }

  const start = async (payload: StartBody) => {
    setError(null)
    const r = await fetch(START_URL, { method: 'POST', headers: JSON_HDR, body: JSON.stringify(payload) }).catch(() => null)
    const d = r?.ok ? ((await r.json().catch(() => null)) as StartResponse | null) : null
    if (!d?.id) {
      setError(r && !r.ok ? await responseError(t, r) : t('support.conversation.sendError'))
      return false
    }
    onStarted(d.id)
    // Closed while sending: the conversation still opens, and a dialog opened since stays open.
    if (alive.current) onClose()
    return true
  }

  const sendTemplate = async (slug: string, variables: Record<string, string>) => {
    if (!target || (asksFirst(target) && !consent)) return false
    const to =
      target.kind === 'phone'
        ? { kind: 'phone' as const, phone: target.phone, name: null, consent: true as const }
        : { kind: target.kind, id: target.id, ...(asksFirst(target) ? { consent: true as const } : {}) }
    return start({ to, channel: 'whatsapp', template: { slug, variables } })
  }

  const sendEmail = async () => {
    if (target?.kind !== 'owner' || !subject.trim() || !body.trim() || sending) return
    setSending(true)
    await start({ to: { kind: 'owner', id: target.id }, channel: 'email', subject: subject.trim(), body: body.trim() })
    setSending(false)
  }

  const existing = target && target.kind !== 'phone' ? target.existingId : null
  const refusal = target && !asksFirst(target) ? waRefusal(target) : null
  const number: WaNumber = target && target.kind !== 'phone' && target.whatsapp ? target.whatsapp.number : 'team'
  const marketing = !!(target && target.kind !== 'phone' && target.whatsapp?.marketing)
  const hint = target
    ? [
        target.kind === 'owner' && !target.email ? t('support.start.noEmail') : null,
        channel === 'whatsapp' && !refusal ? (number === 'ecom' ? t('support.start.fromNumber.ecom') : t('support.start.fromNumber.team')) : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : ''

  return (
    <div className="space-y-4">
      <FormField label={t('support.start.to')} htmlFor={target ? undefined : searchId}>
        {target ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2.5 rounded-lg border border-border-default bg-surface px-3 py-2">
              {target.kind === 'phone' ? (
                <>
                  <PhoneDot />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                    <Ltr>{target.phone}</Ltr>
                  </span>
                </>
              ) : (
                <Person x={target} full />
              )}
              <button type="button" autoFocus onClick={change} className={`${btnGhost} shrink-0 max-md:h-control`}>
                {t('support.composer.change')}
              </button>
            </div>
            {existing && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-primary-500/10 px-3 py-2">
                <p className="min-w-0 flex-1 basis-48 text-xs text-foreground-secondary">{t('support.start.already')}</p>
                <button type="button" onClick={() => openExisting(existing)} className={`${btnGhost} shrink-0 bg-surface max-md:h-control`}>
                  {t('support.start.openExisting')}
                </button>
              </div>
            )}
          </div>
        ) : (
          <TargetSearch id={searchId} q={q} onQuery={setQ} onPick={choose} autoFocus={back} />
        )}
      </FormField>

      {target && (
        <>
          <FormField label={t('support.start.channel')} hint={hint || undefined}>
            <SegmentedControl<Channel>
              ariaLabel={t('support.start.channel')}
              value={channel}
              onChange={c => {
                setChannel(c)
                setError(null)
              }}
              options={[
                { value: 'whatsapp', label: <><MessageCircle aria-hidden className="me-1 h-3.5 w-3.5" />{channelText(t, 'whatsapp')}</> },
                ...(canEmail(target) ? [{ value: 'email' as const, label: <><Mail aria-hidden className="me-1 h-3.5 w-3.5" />{channelText(t, 'email')}</> }] : []),
              ]}
              className="max-md:h-control"
            />
          </FormField>

          {channel === 'whatsapp' &&
            (refusal ? (
              <div role="status" className="break-words rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                {refusalText(t, refusal)}
              </div>
            ) : (
              <div className="space-y-3">
                {asksFirst(target) && (
                  <div>
                    <Toggle checked={consent} onChange={setConsent} label={t('support.start.consent')} />
                    <p className="mt-1 ps-12 text-xs text-foreground-muted">{t('support.start.consentHint')}</p>
                  </div>
                )}
                <TemplatePicker
                  key={keyOf(target)}
                  source={templatesSource(number)}
                  approvedOnly
                  menu="down"
                  intro={t('support.start.whatsappIntro')}
                  customerName={target.kind === 'phone' ? null : target.name}
                  unavailable={tpl => templateUnavailable(t, tpl, marketing)}
                  blocked={asksFirst(target) && !consent ? t('support.start.consentFirst') : null}
                  onSend={sendTemplate}
                  bare
                />
              </div>
            ))}

          {channel === 'email' && target.kind === 'owner' && (
            <div className="space-y-4">
              <FormField label={t('support.start.subject')} htmlFor={subjectId}>
                <TextInput id={subjectId} value={subject} maxLength={MAX_SUBJECT} onChange={e => setSubject(e.target.value)} className="max-md:min-h-control" />
              </FormField>
              <FormField label={t('support.start.text')} htmlFor={bodyId}>
                <TextArea
                  dir="auto"
                  id={bodyId}
                  value={body}
                  rows={6}
                  maxLength={MAX_BODY}
                  onChange={e => setBody(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault()
                      void sendEmail()
                    }
                  }}
                />
              </FormField>
              <div className="flex justify-end">
                <FormButton type="button" pending={sending} pendingLabel={t('support.conversation.sending')} disabled={!subject.trim() || !body.trim()} onClick={() => void sendEmail()} className="max-md:h-control">
                  {t('support.conversation.send')}
                </FormButton>
              </div>
            </div>
          )}
        </>
      )}

      {error && (
        <p role="alert" className="break-words text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  )
}

/** The To field's search with its list attached: "Write to" first when the text is a phone number, then known owners and leads. */
function TargetSearch({ id, q, onQuery, onPick, autoFocus }: { id: string; q: string; onQuery: (q: string) => void; onPick: (x: Target) => void; autoFocus?: boolean }) {
  const t = useTranslations('controller.console')
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<{ q: string; targets: StartTarget[]; error: string | null } | null>(null)
  const [active, setActive] = useState(0)
  const listId = useId()
  const box = useRef<HTMLDivElement>(null)
  const term = q.trim()

  useEffect(() => {
    if (term.length < 2) return
    let dead = false
    const timer = setTimeout(async () => {
      const r = await fetch(`${START_URL}?q=${encodeURIComponent(term)}`).catch(() => null)
      const d = r?.ok ? ((await r.json().catch(() => null)) as StartSearchResponse | null) : null
      const error = !r ? t('support.start.searchError') : r.ok ? null : await responseError(t, r)
      if (dead) return
      setResult({ q: term, targets: d?.targets ?? [], error })
      setActive(0)
    }, 300)
    return () => {
      dead = true
      clearTimeout(timer)
    }
  }, [term, t])

  const phone = typedPhone(q)
  // Only the answer for the text as it stands, so Enter never picks a row from an earlier search.
  const fresh = result?.q === term
  const searching = term.length >= 2 && !fresh
  const failed = fresh ? result?.error ?? null : null
  const targets = fresh ? result?.targets ?? [] : []
  // A store owner's number starts from the owner (their number and its templates): the owner's row, not "Write to".
  const ownerNumber = !!phone && targets.some(x => x.kind === 'owner' && !!x.phone && last10(x.phone) === last10(phone))
  const rows: Target[] = phone && !ownerNumber ? [{ kind: 'phone', phone }, ...targets] : targets
  const shown = open && (rows.length > 0 || term.length >= 2)
  const act = Math.min(active, rows.length - 1)

  const pick = (x: Target) => {
    setOpen(false)
    onPick(x)
  }
  const move = (i: number) => {
    setActive(i)
    document.getElementById(`${listId}-${i}`)?.scrollIntoView?.({ block: 'nearest' })
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!shown) setOpen(true)
      else move(Math.max(0, Math.min(act + 1, rows.length - 1)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      move(Math.max(0, act - 1))
    } else if (e.key === 'Enter' && shown && rows[act]) {
      e.preventDefault()
      pick(rows[act])
    } else if (e.key === 'Escape' && shown) {
      // Closes the list, not the dialog.
      e.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div ref={box} className="relative">
      <span aria-hidden className="pointer-events-none absolute inset-y-0 start-2.5 flex items-center text-foreground-muted">
        <Search className="h-4 w-4" />
      </span>
      <TextInput
        id={id}
        role="combobox"
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && act >= 0 ? `${listId}-${act}` : undefined}
        autoComplete="off"
        autoFocus={autoFocus}
        value={q}
        placeholder={t('support.start.searchPlaceholder')}
        onChange={e => {
          onQuery(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKey}
        className="ps-8 max-md:min-h-control"
      />
      {/* A click in the list (a row, its scrollbar) keeps focus in the field, so its blur doesn't close the list. */}
      <Popover as="ul" open={shown} anchor={box} placement="bottom-start" sameWidth onDismiss={() => setOpen(false)} id={listId} role="listbox" aria-label={t('support.start.to')} onMouseDown={e => e.preventDefault()} className="max-h-72 overflow-y-auto rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
        {rows.map((x, i) => (
          <li key={keyOf(x)} id={`${listId}-${i}`} role="option" aria-selected={i === act}>
            <button type="button" tabIndex={-1} onMouseEnter={() => setActive(i)} onClick={() => pick(x)} className={`flex w-full items-center gap-2.5 px-3 py-2 text-start max-md:min-h-control ${i === act ? 'bg-surface-secondary' : ''}`}>
              {x.kind === 'phone' ? (
                <>
                  <PhoneDot />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                    <WriteTo phone={x.phone} />
                  </span>
                </>
              ) : (
                <Person x={x} mark />
              )}
            </button>
          </li>
        ))}
        {searching && (
          <li className="flex items-center gap-2 px-3 py-2 text-xs text-foreground-muted">
            <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
            {t('support.start.searching')}
          </li>
        )}
        {failed && <li className="break-words px-3 py-2 text-xs text-red-600 dark:text-red-400">{failed}</li>}
        {fresh && !failed && rows.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">{t('support.start.noMatch')}</li>}
      </Popover>
    </div>
  )
}

/** Avatar, name, one muted line (store · phone or email; the summary shows both) and owner or lead. */
function Person({ x, full, mark }: { x: StartTarget; full?: boolean; mark?: boolean }) {
  const t = useTranslations('controller.console')
  const kind = x.kind === 'owner' ? t('support.start.owner') : t('support.start.lead')
  const name = x.name || x.store || x.phone || x.email || kind
  const store = x.store && x.store !== name ? x.store : null
  const contacts = [x.phone, x.email].filter((v): v is string => !!v && v !== name).slice(0, full ? 2 : 1)
  const line = [store, ...contacts].filter(Boolean).join(' · ')
  return (
    <>
      <WaAvatar name={name} colorKey={x.id} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span title={name} className="min-w-0 truncate text-sm font-medium text-foreground">
            {name === x.phone || name === x.email ? <Ltr>{name}</Ltr> : name}
          </span>
          {mark && x.existingId && (
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-primary-600 dark:text-primary-400">
              <MessagesSquare aria-hidden className="h-3 w-3" />
              {t('support.start.inSupport')}
            </span>
          )}
        </span>
        {line && (
          <span title={line} className="block truncate text-xs text-foreground-muted">
            {store}
            {contacts.map((c, i) => (
              <Fragment key={c}>
                {store || i ? ' · ' : null}
                <Ltr>{c}</Ltr>
              </Fragment>
            ))}
          </span>
        )}
      </span>
      <span className="shrink-0">
        <Badge tone={x.kind === 'owner' ? 'blue' : 'muted'}>{kind}</Badge>
      </span>
    </>
  )
}

function PhoneDot() {
  return (
    <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-500/15 text-primary-700 dark:text-primary-300">
      <Phone className="h-4 w-4" />
    </span>
  )
}

/** "Write to {phone}" with the number kept left to right: t() fills in text only, so the sentence is split around a marker. */
function WriteTo({ phone }: { phone: string }) {
  const t = useTranslations('controller.console')
  const [before, after] = t('support.start.writeTo', { phone: SLOT }).split(SLOT)
  return (
    <>
      {before}
      <Ltr>{phone}</Ltr>
      {after}
    </>
  )
}
