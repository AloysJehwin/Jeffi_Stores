'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link2, Loader2, Mic, Paperclip, SendHorizontal } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import type { AttachmentInput, RecordHit, RecordRef } from '@/lib/team-hub/types'
import { useTeamFeatures } from './hooks'
import PendingTray, { type Pending, type PendingRecord } from './PendingTray'
import RecordBrowser from './RecordBrowser'
import { RecordResults, useRecordSearch } from './RecordPicker'
import Popover from '@/components/ui/Popover'
import { MemberAvatar } from './TeamAvatar'
import VoiceRecorder, { canRecordVoice } from './VoiceRecorder'
import { ACCEPT, kindOfFile, precheck, readMeta, toInput, uploadAttachment } from './upload'
import type { MemberLite } from './shared'

export interface ComposerProps {
  apiBase: string
  channelId: string
  members: MemberLite[]
  threadRootId?: string | null
  placeholder?: string
  onPosted?: (message: any) => void
  /** Files dropped on the surrounding pane; a fresh object each drop. */
  incoming?: { files: File[] } | null
}

/** The `@word` being typed at the caret, if any. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret))
  return m ? { start: caret - m[2].length - 1, query: m[2].toLowerCase() } : null
}

/** The `#word` being typed at the caret, if any: it searches records instead of mentioning. */
export function hashAt(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)#([^\s#]*)$/.exec(text.slice(0, caret))
  return m ? { start: caret - m[2].length - 1, query: m[2] } : null
}

const round = 'flex h-10 max-md:h-control w-10 max-md:w-control shrink-0 items-center justify-center rounded-full'
const ghost = `${round} text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40`
const MAX_FILES = 10
let seq = 0

// Enter sends, Shift+Enter breaks the line. While the @ or # list is open, arrows and Enter drive it. Files attach by picker, paste or drop.
export default function Composer({ apiBase, channelId, members, threadRootId, placeholder = 'Message, or @ to mention', onPosted, incoming }: ComposerProps) {
  const toast = useActionToast()
  const features = useTeamFeatures()
  const [text, setText] = useState('')
  const [items, setItems] = useState<Pending[]>([])
  const [records, setRecords] = useState<PendingRecord[]>([])
  const [busy, setBusy] = useState(false)
  const [caret, setCaret] = useState(0)
  const [hi, setHi] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const [picker, setPicker] = useState(false)
  const [recording, setRecording] = useState(false)
  const [canVoice, setCanVoice] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const pick = useRef<HTMLInputElement>(null)
  const ctrls = useRef(new Map<string, AbortController>())
  const itemsRef = useRef(items)
  itemsRef.current = items

  useEffect(() => setCanVoice(canRecordVoice()), [])
  useEffect(
    () => () => {
      ctrls.current.forEach(c => c.abort())
      itemsRef.current.forEach(p => p.preview && URL.revokeObjectURL?.(p.preview))
    },
    []
  )

  const at = dismissed ? null : mentionAt(text, caret)
  const options = useMemo(() => (at ? members.filter(m => m.name.toLowerCase().includes(at.query)).slice(0, 6) : []), [at, members])
  const tag = dismissed || !features.records ? null : hashAt(text, caret)
  const found = useRecordSearch(apiBase, tag?.query ?? '', null, !!tag)
  const mentionOpen = options.length > 0
  const hashOpen = !!tag && !mentionOpen
  const uploading = items.some(p => p.status === 'uploading')
  const ready = items.filter(p => p.status === 'done' && p.attachment)
  const canSend = !busy && !uploading && !recording && (!!text.trim() || ready.length > 0 || records.length > 0)

  // Grow with the text up to the cap.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    // Empty: one row (Chrome counts a wrapped placeholder in scrollHeight).
    if (!text) {
      el.style.height = ''
      return
    }
    el.style.height = 'auto'
    if (el.scrollHeight) el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [text])

  const focusAt = (pos: number) =>
    requestAnimationFrame(() => {
      box.current?.focus()
      box.current?.setSelectionRange(pos, pos)
    })

  const insert = (m: MemberLite) => {
    if (!at) return
    const next = `${text.slice(0, at.start)}@${m.name} ${text.slice(caret)}`
    const pos = at.start + m.name.length + 2
    setText(next)
    setCaret(pos)
    setHi(0)
    focusAt(pos)
  }

  const addRecord = (h: RecordRef & { title?: string }) => {
    setRecords(list => (list.length >= MAX_FILES || list.some(r => r.ref.kind === h.kind && r.ref.id === h.id) ? list : [...list, { ref: { kind: h.kind, id: h.id }, title: h.title }]))
  }

  // Picking from the `#` list: the typed `#text` leaves the body and a chip takes its place.
  const pickHash = (h: RecordHit) => {
    if (!tag) return
    const before = text.slice(0, tag.start)
    const after = text.slice(caret)
    const next = before.endsWith(' ') && after.startsWith(' ') ? before + after.slice(1) : before + after
    setText(next)
    setCaret(before.length)
    setHi(0)
    addRecord(h)
    focusAt(before.length)
  }

  const patch = useCallback((id: string, p: Partial<Pending>) => setItems(list => list.map(x => (x.id === id ? { ...x, ...p } : x))), [])
  const drop = (id: string) => {
    ctrls.current.get(id)?.abort()
    ctrls.current.delete(id)
    setItems(list => {
      list.find(x => x.id === id)?.preview && URL.revokeObjectURL?.(list.find(x => x.id === id)!.preview!)
      return list.filter(x => x.id !== id)
    })
  }

  const startUpload = useCallback(
    (file: File) => {
      const id = `u${++seq}`
      const kind = kindOfFile(file)
      const ctrl = new AbortController()
      ctrls.current.set(id, ctrl)
      const preview = kind === 'image' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : undefined
      setItems(list => [...list, { id, file, kind, status: 'uploading', progress: 0, meta: {}, preview }])
      Promise.all([uploadAttachment(apiBase, file, { signal: ctrl.signal, onProgress: p => patch(id, { progress: p }) }), readMeta(file, kind)])
        .then(([attachment, meta]) => patch(id, { status: 'done', progress: 1, attachment, meta }))
        .catch((e: Error) => {
          if (e?.name === 'AbortError') return
          patch(id, { status: 'error', error: e?.message ?? 'Upload failed' })
          toast.error(e?.message ?? 'Upload failed')
        })
        .finally(() => ctrls.current.delete(id))
    },
    [apiBase, patch, toast]
  )

  const addFiles = useCallback(
    (list: FileList | File[] | null) => {
      const files = Array.from(list ?? [])
      let room = MAX_FILES - itemsRef.current.length
      for (const f of files) {
        const bad = precheck(f)
        if (bad) {
          toast.error(bad)
          continue
        }
        if (room <= 0) {
          toast.error(`You can attach up to ${MAX_FILES} files to one message`)
          break
        }
        room -= 1
        startUpload(f)
      }
      if (pick.current) pick.current.value = ''
    },
    [startUpload, toast]
  )

  useEffect(() => {
    if (incoming?.files.length) addFiles(incoming.files)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming])

  const post = async (json: { body: string; attachments: AttachmentInput[]; records: RecordRef[] }) => {
    const r = await api(`${apiBase}/channels/${channelId}/messages`, { method: 'POST', json: { ...json, threadRootId: threadRootId ?? null } })
    if (!r.ok) toast.error(r.data.error ?? 'Could not send')
    else onPosted?.((r.data as any).message)
    return r.ok
  }

  const send = async () => {
    if (!canSend) return
    setBusy(true)
    const ok = await post({ body: text.trim(), attachments: ready.map(p => toInput(p.attachment!, p.file.name, p.meta)), records: records.map(r => r.ref) })
    setBusy(false)
    if (!ok) return
    items.forEach(p => p.preview && URL.revokeObjectURL?.(p.preview))
    setText('')
    setItems([])
    setRecords([])
    requestAnimationFrame(() => box.current?.focus())
  }

  const sendVoice = async (file: File, seconds: number) => {
    setRecording(false)
    setBusy(true)
    try {
      const a = await uploadAttachment(apiBase, file)
      await post({ body: '', attachments: [toInput(a, file.name, { duration: seconds }, true)], records: [] })
    } catch (e) {
      toast.error((e as Error)?.message ?? 'Could not send the voice note')
    }
    setBusy(false)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (mentionOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setHi(i => (i + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        insert(options[hi] ?? options[0])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setDismissed(true)
        return
      }
    }
    if (hashOpen) {
      if (e.key === 'Escape') {
        e.preventDefault()
        setDismissed(true)
        return
      }
      if (found.hits.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault()
        setHi(i => (i + (e.key === 'ArrowDown' ? 1 : found.hits.length - 1)) % found.hits.length)
        return
      }
      if (found.hits.length && (e.key === 'Enter' || e.key === 'Tab')) {
        e.preventDefault()
        pickHash(found.hits[hi] ?? found.hits[0])
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  return (
    <div className="relative shrink-0 border-t border-border-default bg-surface px-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-3">
      {mentionOpen && (
        <Popover as="ul" open anchor={box} placement="top-start" role="listbox" aria-label="Mention a teammate" className="max-h-56 w-64 overflow-auto rounded-xl border border-border-default bg-surface-elevated py-1 shadow-xl">
          {options.map((m, i) => (
            <li key={m.adminId} role="option" aria-selected={i === hi}>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => insert(m)} className={`flex w-full items-center gap-2 px-3 py-1.5 max-md:min-h-control text-start text-sm ${i === hi ? 'bg-surface-secondary' : ''}`}>
                <MemberAvatar name={m.name} id={m.adminId} online={m.online} size="xs" />
                <span className="truncate text-foreground">{m.name}</span>
              </button>
            </li>
          ))}
        </Popover>
      )}
      {hashOpen && (
        <Popover open anchor={box} placement="top-start" className="w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border border-border-default bg-surface-elevated shadow-xl">
          <RecordResults hits={found.hits} hi={hi} loading={found.loading} query={tag!.query} onPick={pickHash} onHover={setHi} label="Share a record" />
        </Popover>
      )}
      {features.records && (
        <RecordBrowser
          open={picker}
          apiBase={apiBase}
          limit={Math.max(0, MAX_FILES - records.length)}
          attached={records.map(r => r.ref)}
          onClose={() => setPicker(false)}
          onShare={picks => {
            picks.forEach(addRecord)
            box.current?.focus()
          }}
        />
      )}
      <PendingTray items={items} records={records} onCancel={drop} onRemoveRecord={ref => setRecords(list => list.filter(r => !(r.ref.kind === ref.kind && r.ref.id === ref.id)))} />
      {recording ? (
        <VoiceRecorder onCancel={() => setRecording(false)} onSend={(f, s) => void sendVoice(f, s)} />
      ) : (
        <div className="flex items-end gap-1.5">
          <input ref={pick} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Attach files" accept={ACCEPT} onChange={e => addFiles(e.target.files)} />
          <button type="button" aria-label="Attach files" title="Attach files" disabled={busy} onClick={() => pick.current?.click()} className={ghost}>
            <Paperclip className="h-5 w-5" aria-hidden />
          </button>
          {features.records && (
            <button type="button" data-record-trigger aria-label="Share a record" title="Share a record" aria-expanded={picker} disabled={busy} onClick={() => setPicker(o => !o)} className={`${ghost} ${picker ? 'bg-surface-secondary' : ''}`}>
              <Link2 className="h-5 w-5" aria-hidden />
            </button>
          )}
          <textarea
            ref={box}
            aria-label="Message"
            rows={1}
            value={text}
            placeholder={placeholder}
            disabled={busy}
            onChange={e => {
              setText(e.target.value)
              setCaret(e.target.selectionStart ?? e.target.value.length)
              setDismissed(false)
              setHi(0)
            }}
            onSelect={e => setCaret(e.currentTarget.selectionStart ?? 0)}
            onKeyDown={onKey}
            onPaste={e => {
              if (!e.clipboardData?.files?.length) return
              e.preventDefault()
              addFiles(e.clipboardData.files)
            }}
            className="max-h-40 min-h-10 max-md:min-h-control min-w-0 flex-1 resize-none rounded-2xl bg-surface-secondary px-3.5 py-2.5 max-md:py-1.5 text-sm leading-5 text-foreground placeholder:truncate placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400 disabled:opacity-60"
          />
          {canVoice ? (
            <button type="button" aria-label="Record a voice note" title="Record a voice note" disabled={busy} onClick={() => setRecording(true)} className={ghost}>
              <Mic className="h-5 w-5" aria-hidden />
            </button>
          ) : null}
          <button type="button" aria-label="Send" title={uploading ? 'Waiting for uploads to finish' : 'Send'} disabled={!canSend} onClick={() => void send()} className={`${round} bg-primary-500 text-white hover:bg-primary-600 disabled:bg-surface-secondary disabled:text-foreground-muted`}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <SendHorizontal className="h-5 w-5" aria-hidden />}
          </button>
        </div>
      )}
    </div>
  )
}
