'use client'

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { FileText, Image as ImageIcon, ListChecks, Loader2, MessageSquareText, Mic, Package, Paperclip, Pencil, Plus, Receipt, SendHorizontal, Smile, Sparkles, Trash2, X } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import TemplatePicker from '@/components/admin/support/TemplatePicker'
import { firstNameOf } from '@/components/admin/support/templates'
import AutoGrowTextarea from '@/components/ui/AutoGrowTextarea'
import { kindOf, type ReadyAttachment } from '@/components/chat/Composer'
import { fileSize } from '@/components/chat/format'
import VoiceRecorder, { voiceSupported } from '@/components/chat/VoiceRecorder'
import type { CatalogMatch } from '@/lib/support/inbox-types'
import type { SupportMessage, SupportSession } from '@/lib/support/types'
import { chatPath, uploadChatFile, wa } from './api'
import DocumentsMenu from './DocumentsMenu'
import EmojiPicker from './EmojiPicker'
import OpsApiScope from './OpsApiScope'
import ProductPicker from './ProductPicker'
import AskAiBridge, { aiContext, AI_PREFIX, type AskAi } from './composer/AskAiBridge'
import InteractivePanel from './composer/InteractivePanel'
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

export const DEFAULT_QUICK_REPLIES = ['Hello {name}! Thanks for reaching out. How can I help you today?', 'Thank you {name}, let me check and get back to you shortly.', 'Could you share your order number so I can look into it?', 'Is there anything else I can help you with?']
const qrKey = () => `jeffi:wa:quick-replies:${typeof window !== 'undefined' ? window.location.hostname : ''}`

export const fillName = (text: string, name: string | null | undefined) => text.replace(/\{name\}/g, firstNameOf(name) || 'there')

function loadReplies(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(qrKey()) ?? 'null')
    if (Array.isArray(raw) && raw.every(x => typeof x === 'string')) return raw
  } catch {
    /* unavailable or corrupt */
  }
  return DEFAULT_QUICK_REPLIES
}

function QuickReplies({ name, onPick }: { name: string; onPick: (t: string) => void }) {
  const [list, setList] = useState<string[]>(DEFAULT_QUICK_REPLIES)
  const [edit, setEdit] = useState(false)
  const [draft, setDraft] = useState('')
  useEffect(() => setList(loadReplies()), [])
  const save = (next: string[]) => {
    setList(next)
    try {
      localStorage.setItem(qrKey(), JSON.stringify(next))
    } catch {
      /* private mode */
    }
  }
  return (
    <div role="dialog" aria-label="Quick replies" className="absolute bottom-full mb-2 left-0 z-20 w-[min(22rem,88vw)] rounded-xl border border-border-default bg-surface-elevated shadow-xl overflow-hidden">
      <div className="flex items-center px-3 py-2 border-b border-border-default">
        <p className="flex-1 text-xs font-semibold text-foreground-secondary">Quick replies</p>
        <button type="button" onClick={() => setEdit(v => !v)} aria-pressed={edit} className="inline-flex items-center gap-1 text-[11px] font-medium text-primary-600 dark:text-primary-400">
          <Pencil className="w-3 h-3" /> {edit ? 'Done' : 'Edit'}
        </button>
      </div>
      <ul className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
        {list.map((r, i) => (
          <li key={`${i}:${r}`} className="flex items-start gap-1">
            <button type="button" onClick={() => !edit && onPick(fillName(r, name))} className="flex-1 text-left text-xs text-foreground-secondary hover:text-foreground hover:bg-surface-secondary rounded-lg px-2.5 py-2">
              {r}
            </button>
            {edit && (
              <button type="button" aria-label="Delete quick reply" onClick={() => save(list.filter((_, j) => j !== i))} className="h-8 w-8 shrink-0 rounded-lg flex items-center justify-center text-red-500 hover:bg-surface-secondary">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </li>
        ))}
        {!list.length && <li className="px-2.5 py-2 text-xs text-foreground-muted">No quick replies yet.</li>}
      </ul>
      {edit && (
        <form
          className="flex gap-1.5 p-2 border-t border-border-default"
          onSubmit={e => {
            e.preventDefault()
            if (draft.trim()) {
              save([...list, draft.trim()])
              setDraft('')
            }
          }}
        >
          <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="New reply, {name} fills the customer’s first name" aria-label="New quick reply" className="flex-1 min-w-0 h-8 px-2 rounded-lg border border-border-default bg-surface text-xs text-foreground" />
          <button type="submit" aria-label="Add quick reply" className="h-8 w-8 rounded-lg bg-primary-500 text-white flex items-center justify-center">
            <Plus className="w-4 h-4" />
          </button>
        </form>
      )}
    </div>
  )
}

const WaComposer = forwardRef<WaComposerHandle, Props>(function WaComposer({ chat, windowOpen, replyTo, onCancelReply, onSend, onSent, onTemplateSent, suggested }, ref) {
  const toast = useActionToast()
  const [text, setText] = useState('')
  const [mode, setMode] = useState<'reply' | 'note'>('reply')
  const [panel, setPanel] = useState<'emoji' | 'attach' | 'quick' | 'products' | 'documents' | 'buttons' | null>(null)
  const [pending, setPending] = useState<Pending[]>([])
  const [recording, setRecording] = useState(false)
  const [voiceBusy, setVoiceBusy] = useState(false)
  const [canVoice, setCanVoice] = useState(false)
  const [ai, setAi] = useState<AskAi | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const media = useRef<HTMLInputElement>(null)
  const docs = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => setCanVoice(voiceSupported()), [])
  useImperativeHandle(ref, () => ({
    fill: t => {
      setMode('reply')
      setText(t)
      setTimeout(() => input.current?.focus(), 0)
    },
    focus: () => input.current?.focus(),
  }))
  useEffect(() => {
    if (panel !== 'emoji' && panel !== 'attach' && panel !== 'quick') return
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setPanel(null)
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [panel])
  useEffect(() => {
    if (replyTo) input.current?.focus()
  }, [replyTo])

  const templateMode = !windowOpen && mode === 'reply'
  const note = mode === 'note'
  const uploading = pending.some(p => !p.ready && !p.error)
  const ready = pending.filter(p => p.ready).map(p => p.ready!)
  // "@AI <question>" goes to the admin assistant, never to the customer.
  const askText = !note && ai && AI_PREFIX.test(text) ? text.replace(AI_PREFIX, '').trim() : null
  const canSend = !uploading && !voiceBusy && (askText !== null ? !!askText : note ? !!text.trim() : !!text.trim() || ready.length > 0)

  const addFiles = (files: File[]) => {
    for (const file of files.slice(0, Math.max(0, 10 - pending.length))) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`
      const kind = kindOf(file.type, file.name)
      const previewUrl = kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : null
      setPending(p => [...p, { key, name: file.name, size: file.size, kind, previewUrl, progress: 0 }])
      uploadChatFile(chat.id, file, pct => setPending(p => p.map(x => (x.key === key ? { ...x, progress: pct } : x))))
        .then(r => setPending(p => p.map(x => (x.key === key ? { ...x, progress: 100, ready: { ...r, previewUrl } } : x))))
        .catch(err => setPending(p => p.map(x => (x.key === key ? { ...x, error: err instanceof Error ? err.message : 'Upload failed' } : x))))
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
        toast.error(r.error ?? 'Could not save the note')
        setText(body)
      } else toast.success('Note saved')
      return
    }
    onSend({ text: text.trim(), attachments: ready, replyTo })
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
      const r = await uploadChatFile(chat.id, file, () => {})
      onSend({ text: '', attachments: [r], replyTo })
      onCancelReply()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send the voice note')
    } finally {
      setVoiceBusy(false)
    }
  }

  const sendTemplate = async (slug: string, variables: Record<string, string>) => {
    const r = await wa.api(chatPath(chat.id, 'template'), 'POST', { slug, variables })
    if (!r.ok) {
      toast.error(r.error ?? 'Could not send the template')
      return false
    }
    toast.success('Template sent')
    onTemplateSent?.()
    return true
  }

  const tool = 'h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40'
  const toggle = (p: NonNullable<typeof panel>) => setPanel(v => (v === p ? null : p))

  const modeSwitch = (
    <div role="tablist" aria-label="Message type" className="inline-flex rounded-lg bg-surface-secondary p-0.5 text-xs font-medium">
      {(['reply', 'note'] as const).map(m => (
        <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={`px-3 h-6 rounded-md ${mode === m ? (m === 'note' ? 'bg-amber-500 text-white' : 'bg-surface-elevated text-foreground shadow-sm') : 'text-foreground-muted hover:text-foreground'}`}>
          {m === 'reply' ? 'Reply' : 'Note'}
        </button>
      ))}
    </div>
  )

  return (
    <div className="shrink-0 bg-surface">
      <AskAiBridge onAi={setAi} />
      {panel === 'products' && !templateMode && <ProductPicker chatId={chat.id} windowOpen={windowOpen} suggested={suggested} onClose={() => setPanel(null)} onSent={m => onSent?.(m)} onUseTemplate={() => setPanel(null)} />}
      {panel === 'documents' && !templateMode && <DocumentsMenu chatId={chat.id} windowOpen={windowOpen} onClose={() => setPanel(null)} onSent={m => m && onSent?.([m])} />}
      {panel === 'buttons' && !templateMode && <InteractivePanel chatId={chat.id} windowOpen={windowOpen} onClose={() => setPanel(null)} onSent={m => onSent?.([m])} />}
      <div className="flex items-center gap-2 border-t border-border-default px-3 pt-2">
        {modeSwitch}
        {note && <span className="text-[11px] text-amber-700 dark:text-amber-400">Only your team sees notes</span>}
      </div>
      {templateMode ? (
        <OpsApiScope>
          <TemplatePicker customerName={chat.customer.name} intro="The 24-hour window is closed. Send an approved template to start the conversation again." onSend={sendTemplate} className="!border-t-0" />
        </OpsApiScope>
      ) : (
        <div ref={box} className="px-2.5 sm:px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {replyTo && !note && (
            <div className="mb-1.5 flex items-center gap-2 rounded-lg border-l-4 border-primary-500 bg-surface-secondary pl-2.5 pr-1 py-1">
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-semibold text-primary-700 dark:text-primary-300 truncate">Replying to {replyTo.sender === 'customer' ? replyTo.senderName || chat.customer.name : 'yourself'}</span>
                <span className="block text-xs text-foreground-secondary truncate">{replyTo.text || replyTo.attachments[0]?.name || 'Message'}</span>
              </span>
              <button type="button" onClick={onCancelReply} aria-label="Cancel reply" className="h-7 w-7 shrink-0 rounded-full flex items-center justify-center text-foreground-muted hover:bg-surface">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {askText !== null && (
            <p role="status" className="mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full bg-amber-50 dark:bg-amber-900/20 px-2.5 py-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">
              <Sparkles className="w-3 h-3 shrink-0" /> <span className="min-w-0 truncate">Ask the assistant (not sent to the customer)</span>
            </p>
          )}
          {pending.length > 0 && !note && (
            <ul className="mb-1.5 flex gap-2 overflow-x-auto pb-1" aria-label="Attachments">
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
                  <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setPending(x => x.filter(y => y.key !== p.key))} className="absolute top-0.5 right-0.5 h-5 w-5 rounded-full bg-black/60 text-white flex items-center justify-center">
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
                <button type="button" onClick={() => toggle('emoji')} aria-label="Emoji" aria-expanded={panel === 'emoji'} className={tool}>
                  <Smile className="w-5 h-5" />
                </button>
                {panel === 'emoji' && <EmojiPicker className="absolute bottom-full mb-2 left-0 z-20" onPick={e => { setText(t => t + e); input.current?.focus() }} />}
              </div>
              {!note && (
                <>
                  <div className="relative shrink-0">
                    <button type="button" onClick={() => toggle('attach')} aria-label="Attach" aria-expanded={panel === 'attach'} className={tool}>
                      <Paperclip className="w-5 h-5" />
                    </button>
                    {panel === 'attach' && (
                      <div role="menu" aria-label="Attach" className="absolute bottom-full mb-2 left-0 z-20 w-44 rounded-xl border border-border-default bg-surface-elevated shadow-xl overflow-hidden">
                        <button type="button" role="menuitem" onClick={() => media.current?.click()} className="w-full flex items-center gap-2 px-3 py-2 max-md:min-h-11 text-xs text-foreground hover:bg-surface-secondary">
                          <ImageIcon className="w-4 h-4 text-sky-500" /> Photo & video
                        </button>
                        <button type="button" role="menuitem" onClick={() => docs.current?.click()} className="w-full flex items-center gap-2 px-3 py-2 max-md:min-h-11 text-xs text-foreground hover:bg-surface-secondary">
                          <FileText className="w-4 h-4 text-violet-500" /> Document
                        </button>
                        <button type="button" role="menuitem" onClick={() => { setPanel('buttons') }} className="w-full flex items-center gap-2 px-3 py-2 max-md:min-h-11 text-xs text-foreground hover:bg-surface-secondary">
                          <ListChecks className="w-4 h-4 text-emerald-500" /> Buttons
                        </button>
                        {ai && (
                          <button type="button" role="menuitem" onClick={() => { setPanel(null); setText('@AI '); setTimeout(() => input.current?.focus(), 0) }} className="w-full flex items-center gap-2 px-3 py-2 max-md:min-h-11 text-xs text-foreground hover:bg-surface-secondary">
                            <Sparkles className="w-4 h-4 text-amber-500" /> Ask AI
                          </button>
                        )}
                      </div>
                    )}
                    <input ref={media} type="file" multiple accept="image/*,video/*" aria-label="Choose photos or videos" hidden onChange={e => { addFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
                    <input ref={docs} type="file" multiple aria-label="Choose documents" hidden onChange={e => { addFiles(Array.from(e.target.files ?? [])); e.target.value = '' }} />
                  </div>
                  <div className="relative shrink-0">
                    <button type="button" onClick={() => toggle('quick')} aria-label="Quick replies" aria-expanded={panel === 'quick'} className={tool}>
                      <MessageSquareText className="w-5 h-5" />
                    </button>
                    {panel === 'quick' && <QuickReplies name={chat.customer.name} onPick={t => { setText(t); setPanel(null); input.current?.focus() }} />}
                  </div>
                  <button type="button" onClick={() => toggle('products')} aria-label="Products" aria-pressed={panel === 'products'} className={`${tool} ${panel === 'products' ? 'bg-surface-secondary' : ''}`}>
                    <Package className="w-5 h-5" />
                  </button>
                  <button type="button" onClick={() => toggle('documents')} aria-label="Documents" aria-pressed={panel === 'documents'} className={`${tool} ${panel === 'documents' ? 'bg-surface-secondary' : ''}`}>
                    <Receipt className="w-5 h-5" />
                  </button>
                </>
              )}
              <AutoGrowTextarea
                ref={input}
                value={text}
                maxRows={6}
                rows={1}
                onChange={e => setText(e.target.value)}
                onPaste={e => {
                  const files = Array.from(e.clipboardData?.files ?? [])
                  if (files.length && !note) {
                    e.preventDefault()
                    addFiles(files)
                  }
                }}
                onKeyDown={e => {
                  const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches
                  if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void send()
                  }
                }}
                placeholder={note ? 'Write a note for your team' : ready.length ? 'Add a caption' : 'Type a message'}
                aria-label={note ? 'Note' : 'Message'}
                className={`flex-1 min-w-0 resize-none rounded-2xl border px-3.5 py-2 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 ${note ? 'border-amber-300 bg-amber-50 dark:bg-amber-900/10 focus:ring-amber-400' : 'border-border-default bg-surface-elevated focus:ring-primary-400'}`}
              />
              {text.trim() || ready.length || uploading || note || !canVoice ? (
                <button type="button" onClick={() => void send()} disabled={!canSend} aria-label={note ? 'Save note' : 'Send message'} className={`h-10 w-10 shrink-0 rounded-full text-white flex items-center justify-center disabled:opacity-40 ${note ? 'bg-amber-500 hover:bg-amber-600' : 'bg-primary-500 hover:bg-primary-600'}`}>
                  {uploading || voiceBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <SendHorizontal className="w-4 h-4" />}
                </button>
              ) : (
                <button type="button" onClick={() => setRecording(true)} aria-label="Record a voice note" disabled={voiceBusy} className="h-10 w-10 shrink-0 rounded-full bg-primary-500 hover:bg-primary-600 text-white flex items-center justify-center disabled:opacity-40">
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
