'use client'

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { FileText, Image as ImageIcon, Languages, ListChecks, Loader2, MapPin, MessageSquareText, Mic, Package, Paperclip, Receipt, SendHorizontal, Smile, Sparkles, UserRound, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import TemplatePicker from '@/components/admin/support/TemplatePicker'
import AutoGrowTextarea from '@/components/ui/AutoGrowTextarea'
import { kindOf, type ReadyAttachment } from '@/components/chat/Composer'
import { fileSize } from '@/components/chat/format'
import VoiceRecorder, { voiceSupported } from '@/components/chat/VoiceRecorder'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { CatalogMatch } from '@/lib/support/inbox-types'
import { languageLabel, type SupportMessage, type SupportSession } from '@/lib/support/types'
import { chatPath, uploadChatFile, wa } from './api'
import DocumentsMenu from './DocumentsMenu'
import Popover from '@/components/ui/Popover'
import EmojiPicker from './EmojiPicker'
import OpsApiScope from './OpsApiScope'
import ProductPicker from './ProductPicker'
import AskAiBridge, { aiContext, AI_PREFIX, type AskAi } from './composer/AskAiBridge'
import BlockedBar from './composer/BlockedBar'
import InteractivePanel from './composer/InteractivePanel'
import QuickRepliesPanel from './composer/QuickRepliesPanel'
import { fillName, matchReplies, slashQuery } from './composer/quick-replies'
import { ContactForm, LocationForm } from './composer/ShareForms'
import SlashMenu from './composer/SlashMenu'
import { useQuickReplies } from './composer/useQuickReplies'
import { useTypingPing } from './composer/useTypingPing'
import type { SendInput } from './useWaMessages'

export interface WaComposerHandle {
  /** Replace the text (AI "Use", quick replies) and focus. */
  fill: (text: string) => void
  focus: () => void
}

interface Props {
  chat: SupportSession
  windowOpen: boolean
  replyTo: SupportMessage | null
  onCancelReply: () => void
  onSend: (input: SendInput) => void
  /** Messages the products / documents panels sent (the stream also delivers them; merged by id). */
  onSent?: (messages: SupportMessage[]) => void
  /** A template went out: reload the thread. */
  onTemplateSent?: () => void
  /** The chat changed (unblocked from the composer). */
  onChatChange?: (c: SupportSession) => void
  suggested?: CatalogMatch[]
}

interface Pending {
  key: string
  name: string
  size: number
  kind: ReadyAttachment['kind']
  previewUrl: string | null
  progress: number
  ready?: ReadyAttachment
  error?: string
}

export { fillName }

const WaComposer = forwardRef<WaComposerHandle, Props>(function WaComposer({ chat, windowOpen, replyTo, onCancelReply, onSend, onSent, onTemplateSent, onChatChange, suggested }, ref) {
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const [text, setText] = useState('')
  const [mode, setMode] = useState<'reply' | 'note'>('reply')
  const [panel, setPanel] = useState<'emoji' | 'attach' | 'quick' | 'products' | 'documents' | 'buttons' | 'location' | 'contact' | null>(null)
  const [pending, setPending] = useState<Pending[]>([])
  const [recording, setRecording] = useState(false)
  const [voiceBusy, setVoiceBusy] = useState(false)
  const [canVoice, setCanVoice] = useState(false)
  const [ai, setAi] = useState<AskAi | null>(null)
  const canWrite = useCanWrite('whatsapp')
  const quick = useQuickReplies()
  const [caret, setCaret] = useState(0)
  const [slashOff, setSlashOff] = useState(false)
  const [slashIdx, setSlashIdx] = useState(0)
  const [unblocked, setUnblocked] = useState(false)
  // "Send in customer's language": the reply is translated, shown, and sent only once the member confirms it.
  const [inCustomer, setInCustomer] = useState(false)
  const [preview, setPreview] = useState<{ text: string; lang: string } | null>(null)
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const media = useRef<HTMLInputElement>(null)
  const docs = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const emojiBtn = useRef<HTMLButtonElement>(null)
  const attachBtn = useRef<HTMLButtonElement>(null)
  const quickBtn = useRef<HTMLButtonElement>(null)
  useEffect(() => setCanVoice(voiceSupported()), [])
  // Blocked again after an unblock here: show the bar again.
  useEffect(() => { if (!chat.blocked) setUnblocked(false) }, [chat.blocked])
  useImperativeHandle(ref, () => ({
    fill: value => {
      setMode('reply')
      setText(value)
      setTimeout(() => input.current?.focus(), 0)
    },
    focus: () => input.current?.focus(),
  }))
  useEffect(() => {
    if (replyTo) input.current?.focus()
  }, [replyTo])
  useEffect(() => setUnblocked(false), [chat.id, chat.blocked])
  useEffect(() => {
    setPreview(null)
    setPreviewError(null)
  }, [chat.id])

  const templateMode = !windowOpen && mode === 'reply'
  const note = mode === 'note'
  const uploading = pending.some(p => !p.ready && !p.error)
  const ready = pending.filter(p => p.ready).map(p => p.ready!)
  // "@AI <question>" goes to the admin assistant, never to the customer.
  const askText = !note && ai && AI_PREFIX.test(text) ? text.replace(AI_PREFIX, '').trim() : null
  const ping = useTypingPing(chat.id, !note && windowOpen && canWrite)
  const slash = !note && !slashOff ? slashQuery(text, caret) : null
  const slashItems = slash ? matchReplies(quick.replies, slash.query) : []
  const slashOpen = slashItems.length > 0
  const pickSlash = (body: string) => {
    if (!slash) return
    const ins = fillName(body, chat.customer.name)
    const next = text.slice(0, slash.start) + ins + text.slice(caret)
    const at = slash.start + ins.length
    setText(next)
    setCaret(at)
    setTimeout(() => {
      input.current?.focus()
      input.current?.setSelectionRange(at, at)
    }, 0)
  }
  const canSend = !uploading && !voiceBusy && !previewBusy && (askText !== null ? !!askText : note ? !!text.trim() : !!text.trim() || ready.length > 0)

  const uploadWords = { failed: t('waThread.composer.uploadFailed'), tooLarge: t('waThread.composer.fileTooLarge') }
  const addFiles = (files: File[]) => {
    for (const file of files.slice(0, Math.max(0, 10 - pending.length))) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`
      const kind = kindOf(file.type, file.name)
      const previewUrl = kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : null
      setPending(p => [...p, { key, name: file.name, size: file.size, kind, previewUrl, progress: 0 }])
      uploadChatFile(chat.id, file, pct => setPending(p => p.map(x => (x.key === key ? { ...x, progress: pct } : x))), uploadWords)
        .then(r => setPending(p => p.map(x => (x.key === key ? { ...x, progress: 100, ready: { ...r, previewUrl } } : x))))
        .catch(err => setPending(p => p.map(x => (x.key === key ? { ...x, error: err instanceof Error ? err.message : uploadWords.failed } : x))))
    }
    setPanel(null)
  }

  const send = async () => {
    if (!canSend) return
    if (askText !== null) {
      ai!.ask(askText, aiContext(chat.customer.id))
      setText('')
      return
    }
    if (note) {
      const body = text.trim()
      setText('')
      const r = await wa.api(chatPath(chat.id, 'notes'), 'POST', { body })
      if (!r.ok) {
        toast.error(r.error ?? t('waThread.composer.noteSaveFailed'))
        setText(body)
      } else toast.success(t('waThread.composer.noteSaved'))
      return
    }
    if (preview) return sendNow(text.trim(), preview)
    if (inCustomer && text.trim()) return void (await previewReply())
    sendNow(text.trim())
  }

  const previewReply = async () => {
    setPreviewBusy(true)
    setPreviewError(null)
    const r = await wa.api<{ text: string; lang: string; same?: boolean }>(chatPath(chat.id, 'translate-reply'), 'POST', { text: text.trim() })
    setPreviewBusy(false)
    if (!r.ok) setPreviewError(r.status === 402 ? t('waThread.composer.previewWalletEmpty') : t('waThread.composer.previewFailed'))
    else if (r.data.same) sendNow(text.trim())
    else setPreview({ text: r.data.text, lang: r.data.lang })
  }

  const sendNow = (body: string, customerText?: { text: string; lang: string } | null) => {
    onSend({ text: body, attachments: ready, replyTo, customerText: customerText ?? null })
    setPreview(null)
    setPreviewError(null)
    const urls = pending.map(p => p.previewUrl).filter(Boolean) as string[]
    setTimeout(() => urls.forEach(u => URL.revokeObjectURL(u)), 120_000)
    setText('')
    setPending([])
    onCancelReply()
    input.current?.focus()
  }

  const voiceDone = async (file: File) => {
    setRecording(false)
    setVoiceBusy(true)
    try {
      const r = await uploadChatFile(chat.id, file, () => {}, uploadWords)
      onSend({ text: '', attachments: [r], replyTo })
      onCancelReply()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('waThread.composer.voiceFailed'))
    } finally {
      setVoiceBusy(false)
    }
  }

  const sendTemplate = async (slug: string, variables: Record<string, string>) => {
    const r = await wa.api(chatPath(chat.id, 'template'), 'POST', { slug, variables })
    if (!r.ok) {
      toast.error(r.error ?? t('waThread.composer.templateFailed'))
      return false
    }
    toast.success(t('waThread.composer.templateSent'))
    onTemplateSent?.()
    return true
  }

  const tool = 'h-9 max-md:h-control w-9 max-md:w-control shrink-0 rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40'
  const toggle = (p: NonNullable<typeof panel>) => setPanel(v => (v === p ? null : p))

  const modeSwitch = (
    <div role="tablist" aria-label={t('waThread.composer.messageType')} className="inline-flex rounded-lg bg-surface-secondary p-0.5 text-xs font-medium max-md:h-control max-md:p-1">
      {(['reply', 'note'] as const).map(m => (
        <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={`px-3 h-6 max-md:h-full rounded-md max-md:relative max-md:hit-44 ${mode === m ? (m === 'note' ? 'bg-amber-500 text-white' : 'bg-surface-elevated text-foreground shadow-sm') : 'text-foreground-muted hover:text-foreground'}`}>
          {m === 'reply' ? t('waThread.composer.reply') : t('waThread.composer.note')}
        </button>
      ))}
    </div>
  )

  if (chat.blocked && !unblocked) {
    return <BlockedBar chatId={chat.id} onUnblocked={c => { setUnblocked(true); if (c) onChatChange?.(c) }} />
  }

  return (
    <div className="shrink-0 bg-surface">
      <AskAiBridge onAi={setAi} />
      {panel === 'products' && !templateMode && <ProductPicker chatId={chat.id} windowOpen={windowOpen} suggested={suggested} onClose={() => setPanel(null)} onSent={m => onSent?.(m)} onUseTemplate={() => setPanel(null)} />}
      {panel === 'documents' && !templateMode && <DocumentsMenu chatId={chat.id} windowOpen={windowOpen} onClose={() => setPanel(null)} onSent={m => m && onSent?.([m])} />}
      {panel === 'buttons' && !templateMode && <InteractivePanel chatId={chat.id} windowOpen={windowOpen} onClose={() => setPanel(null)} onSent={m => onSent?.([m])} />}
      {panel === 'location' && !templateMode && <LocationForm chatId={chat.id} windowOpen={windowOpen} onClose={() => setPanel(null)} onSent={m => onSent?.([m])} />}
      {panel === 'contact' && !templateMode && <ContactForm chatId={chat.id} windowOpen={windowOpen} onClose={() => setPanel(null)} onSent={m => onSent?.([m])} />}
      <div className="flex items-center gap-2 border-t border-border-default px-3 pt-2">
        {modeSwitch}
        {note && <span className="text-[11px] text-amber-700 dark:text-amber-400">{t('waThread.composer.teamOnly')}</span>}
        {!note && !templateMode && canWrite && (
          <button
            type="button"
            role="switch"
            aria-checked={inCustomer}
            onClick={() => { setInCustomer(v => !v); setPreview(null); setPreviewError(null) }}
            className={`ms-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${inCustomer ? 'bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300' : 'bg-surface-secondary text-foreground-muted'}`}
          >
            <Languages className="w-3 h-3" /> {t('waThread.composer.sendInCustomerLanguage')}
          </button>
        )}
      </div>
      {templateMode ? (
        <OpsApiScope>
          <TemplatePicker customerName={chat.customer.name} intro={t('waThread.composer.templateIntro')} onSend={sendTemplate} className="!border-t-0" />
        </OpsApiScope>
      ) : (
        <div ref={box} className="relative px-2.5 sm:px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {replyTo && !note && (
            <div className="mb-1.5 flex items-center gap-2 rounded-lg border-s-4 border-primary-500 bg-surface-secondary ps-2.5 pe-1 py-1">
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-semibold text-primary-700 dark:text-primary-300 truncate">{replyTo.sender === 'customer' ? t('waThread.composer.replyingTo', { name: replyTo.senderName || chat.customer.name }) : t('waThread.composer.replyingToSelf')}</span>
                <span className="block text-xs text-foreground-secondary truncate">{replyTo.text || replyTo.attachments[0]?.name || t('waThread.composer.message')}</span>
              </span>
              <button type="button" onClick={onCancelReply} aria-label={t('waThread.composer.cancelReply')} className="h-7 max-md:h-control w-7 max-md:w-control shrink-0 rounded-full flex items-center justify-center text-foreground-muted hover:bg-surface">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {inCustomer && !note && (preview || previewBusy || previewError) && (
            <div role="status" className="mb-1.5 rounded-lg border border-border-default bg-surface-secondary px-2.5 py-2 space-y-1.5">
              {previewBusy && <p className="inline-flex items-center gap-1.5 text-xs text-foreground-muted"><Loader2 className="w-3 h-3 animate-spin" /> {t('waThread.composer.translatingReply')}</p>}
              {previewError && <p className="text-xs text-foreground-secondary [overflow-wrap:anywhere]">{previewError}</p>}
              {preview && (
                <>
                  <p className="text-[11px] font-semibold text-primary-700 dark:text-primary-300">{t('waThread.composer.previewTitle', { language: languageLabel(preview.lang) })}</p>
                  <p className="text-sm text-foreground whitespace-pre-wrap break-words">{preview.text}</p>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => void send()} className="h-control px-3 rounded-lg bg-primary-500 hover:bg-primary-600 text-white text-xs font-semibold">{t('waThread.composer.confirmSend')}</button>
                    <button type="button" onClick={() => setPreview(null)} className="h-control px-3 rounded-lg border border-border-default text-xs font-medium text-foreground-secondary hover:bg-surface">{t('waThread.composer.keepEditing')}</button>
                  </div>
                </>
              )}
            </div>
          )}
          {askText !== null && (
            <p role="status" className="mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full bg-amber-50 dark:bg-amber-900/20 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
              <Sparkles className="w-3 h-3 shrink-0" /> <span className="min-w-0 truncate">{t('waThread.composer.askAssistant')}</span>
            </p>
          )}
          {pending.length > 0 && !note && (
            <ul className="mb-1.5 flex gap-2 overflow-x-auto pb-1" aria-label={t('waThread.composer.attachments')}>
              {pending.map(p => (
                <li key={p.key} className="relative shrink-0 w-24 rounded-lg border border-border-default bg-surface-secondary overflow-hidden">
                  <div className="h-16 flex items-center justify-center">
                    {p.kind === 'image' && p.previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.previewUrl} alt={p.name} className="h-full w-full object-cover" />
                    ) : p.kind === 'video' && p.previewUrl ? (
                      <video src={p.previewUrl} className="h-full w-full object-cover" muted />
                    ) : (
                      <FileText className="w-6 h-6 text-foreground-muted" />
                    )}
                  </div>
                  <p className="px-1.5 py-0.5 text-[10px] truncate text-foreground" title={p.name}>{p.name}</p>
                  <p className={`px-1.5 pb-0.5 text-[10px] ${p.error ? 'text-red-500' : 'text-foreground-muted'}`}>{p.error ?? (p.ready ? fileSize(p.size) : `${p.progress}%`)}</p>
                  <button type="button" aria-label={t('waThread.composer.remove', { name: p.name })} onClick={() => setPending(x => x.filter(y => y.key !== p.key))} className="absolute top-0.5 end-0.5 h-5 w-5 rounded-full bg-black/60 text-white flex items-center justify-center max-md:hit-44 max-md:before:top-0 max-md:before:start-auto max-md:before:end-0">
                    <X className="w-3 h-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {recording ? (
            <VoiceRecorder onDone={voiceDone} onCancel={reason => { setRecording(false); if (reason) toast.error(reason) }} />
          ) : (
            <div className="flex items-end gap-1">
              <div className="relative shrink-0">
                <button ref={emojiBtn} type="button" onClick={() => toggle('emoji')} aria-label={t('waThread.composer.emoji')} aria-expanded={panel === 'emoji'} className={tool}>
                  <Smile className="w-5 h-5" />
                </button>
                {panel === 'emoji' && (
                  <Popover open anchor={emojiBtn} placement="top-start" onDismiss={() => setPanel(null)}>
                    <EmojiPicker onPick={e => { setText(v => v + e); input.current?.focus() }} />
                  </Popover>
                )}
              </div>
              {!note && (
                <>
                  <div className="relative shrink-0">
                    <button ref={attachBtn} type="button" onClick={() => toggle('attach')} aria-label={t('waThread.composer.attach')} aria-expanded={panel === 'attach'} className={tool}>
                      <Paperclip className="w-5 h-5" />
                    </button>
                    {panel === 'attach' && (
                      <Popover open anchor={attachBtn} placement="top-start" onDismiss={() => setPanel(null)} role="menu" aria-label={t('waThread.composer.attach')} className="w-44 rounded-xl border border-border-default bg-surface-elevated shadow-xl overflow-hidden">
                        <button type="button" role="menuitem" onClick={() => media.current?.click()} className="w-full flex items-center gap-2 px-3 py-2 max-md:min-h-11 text-xs text-foreground hover:bg-surface-secondary">
                          <ImageIcon className="w-4 h-4 text-sky-500" /> {t('waThread.composer.photoVideo')}
                        </button>
                        <button type="button" role="menuitem" onClick={() => docs.current?.click()} className="w-full flex items-center gap-2 px-3 py-2 max-md:min-h-11 text-xs text-foreground hover:bg-surface-secondary">
                          <FileText className="w-4 h-4 text-violet-500" /> {t('waThread.composer.document')}
                        </button>
                        <button type="button" role="menuitem" onClick={() => { setPanel('buttons') }} className="w-full flex items-center gap-2 px-3 py-2 max-md:min-h-11 text-xs text-foreground hover:bg-surface-secondary">
                          <ListChecks className="w-4 h-4 text-emerald-500" /> {t('waThread.composer.buttons')}
                        </button>
                        {canWrite && windowOpen && (
                          <>
                            <button type="button" role="menuitem" onClick={() => setPanel('location')} className="w-full flex items-center gap-2 px-3 py-2 max-md:min-h-control text-xs text-foreground hover:bg-surface-secondary">
                              <MapPin className="w-4 h-4 text-rose-500" /> {t('waThread.composer.location')}
                            </button>
                            <button type="button" role="menuitem" onClick={() => setPanel('contact')} className="w-full flex items-center gap-2 px-3 py-2 max-md:min-h-control text-xs text-foreground hover:bg-surface-secondary">
                              <UserRound className="w-4 h-4 text-teal-500" /> {t('waThread.composer.contact')}
                            </button>
                          </>
                        )}
                        {ai && (
                          <button type="button" role="menuitem" onClick={() => { setPanel(null); setText('@AI '); setTimeout(() => input.current?.focus(), 0) }} className="w-full flex items-center gap-2 px-3 py-2 max-md:min-h-11 text-xs text-foreground hover:bg-surface-secondary">
                            <Sparkles className="w-4 h-4 text-amber-500" /> {t('waThread.composer.askAi')}
                          </button>
                        )}
                      </Popover>
                    )}
                    <input ref={media} type="file" multiple accept="image/*,video/*" aria-label={t('waThread.composer.choosePhotos')} hidden onChange={e => { addFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
                    <input ref={docs} type="file" multiple aria-label={t('waThread.composer.chooseDocuments')} hidden onChange={e => { addFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
                  </div>
                  <div className="relative shrink-0">
                    <button ref={quickBtn} type="button" onClick={() => { quick.ensure(); toggle('quick') }} aria-label={t('waThread.composer.quickReplies')} aria-expanded={panel === 'quick'} className={tool}>
                      <MessageSquareText className="w-5 h-5" />
                    </button>
                    {panel === 'quick' && <QuickRepliesPanel anchor={quickBtn} onDismiss={() => setPanel(null)} name={chat.customer.name} replies={quick.replies} loaded={quick.loaded} onImport={quick.importLocal} onPick={v => { setText(v); setPanel(null); input.current?.focus() }} />}
                  </div>
                  <button type="button" onClick={() => toggle('products')} aria-label={t('waThread.composer.products')} aria-pressed={panel === 'products'} className={`${tool} ${panel === 'products' ? 'bg-surface-secondary' : ''}`}>
                    <Package className="w-5 h-5" />
                  </button>
                  <button type="button" onClick={() => toggle('documents')} aria-label={t('waThread.composer.documents')} aria-pressed={panel === 'documents'} className={`${tool} ${panel === 'documents' ? 'bg-surface-secondary' : ''}`}>
                    <Receipt className="w-5 h-5" />
                  </button>
                </>
              )}
              {slashOpen && <SlashMenu anchor={box} items={slashItems} active={Math.min(slashIdx, slashItems.length - 1)} onHover={setSlashIdx} onPick={r => pickSlash(r.body)} />}
              <AutoGrowTextarea
                ref={input}
                value={text}
                maxRows={6}
                rows={1}
                onChange={e => {
                  const v = e.target.value
                  setText(v)
                  setPreview(null)
                  setCaret(e.target.selectionStart ?? v.length)
                  setSlashOff(false)
                  setSlashIdx(0)
                  if (slashQuery(v, e.target.selectionStart ?? v.length)) quick.ensure()
                  if (v.trim() && !(ai && AI_PREFIX.test(v))) ping()
                }}
                onClick={e => setCaret(e.currentTarget.selectionStart ?? 0)}
                onKeyUp={e => setCaret(e.currentTarget.selectionStart ?? 0)}
                onPaste={e => {
                  const files = Array.from(e.clipboardData?.files ?? [])
                  if (files.length && !note) {
                    e.preventDefault()
                    addFiles(files)
                  }
                }}
                onKeyDown={e => {
                  if (slashOpen) {
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      e.preventDefault()
                      setSlashIdx(i => (i + (e.key === 'ArrowDown' ? 1 : -1) + slashItems.length) % slashItems.length)
                      return
                    }
                    if (e.key === 'Enter' || e.key === 'Tab') {
                      e.preventDefault()
                      pickSlash(slashItems[Math.min(slashIdx, slashItems.length - 1)].body)
                      return
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      setSlashOff(true)
                      return
                    }
                  }
                  const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches
                  if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void send()
                  }
                }}
                placeholder={note ? t('waThread.composer.notePlaceholder') : ready.length ? t('waThread.composer.captionPlaceholder') : t('waThread.composer.typePlaceholder')}
                aria-label={note ? t('waThread.composer.note') : t('waThread.composer.message')}
                className={`flex-1 min-w-0 resize-none rounded-2xl border px-3.5 py-2 max-md:py-[5px] text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 ${note ? 'border-amber-300 bg-amber-50 dark:bg-amber-900/10 focus:ring-amber-400' : 'border-border-default bg-surface-elevated focus:ring-primary-400'}`}
              />
              {text.trim() || ready.length || uploading || note || !canVoice ? (
                <button type="button" onClick={() => void send()} disabled={!canSend} aria-label={note ? t('waThread.composer.saveNote') : t('waThread.composer.sendMessage')} className={`h-10 max-md:h-control w-10 max-md:w-control shrink-0 rounded-full text-white flex items-center justify-center disabled:opacity-40 ${note ? 'bg-amber-500 hover:bg-amber-600' : 'bg-primary-500 hover:bg-primary-600'}`}>
                  {uploading || voiceBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <SendHorizontal className="w-4 h-4" />}
                </button>
              ) : (
                <button type="button" onClick={() => setRecording(true)} aria-label={t('waThread.composer.recordVoice')} disabled={voiceBusy} className="h-10 max-md:h-control w-10 max-md:w-control shrink-0 rounded-full bg-primary-500 hover:bg-primary-600 text-white flex items-center justify-center disabled:opacity-40">
                  {voiceBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
})

export default WaComposer
