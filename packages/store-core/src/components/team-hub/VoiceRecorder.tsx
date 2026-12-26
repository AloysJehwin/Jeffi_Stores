'use client'

import { useEffect, useRef, useState } from 'react'
import { SendHorizontal, Trash2 } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit'
import { clockTime } from './upload'

export const MAX_VOICE_SECONDS = 300

export const canRecordVoice = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

const round = 'flex h-10 max-md:h-control w-10 max-md:w-control shrink-0 items-center justify-center rounded-full'

/** Replaces the input while recording: red dot, timer, discard and send. Stops at five minutes; releases the mic always. */
export default function VoiceRecorder({ onSend, onCancel }: { onSend: (file: File, seconds: number) => void; onCancel: () => void }) {
  const toast = useActionToast()
  const [seconds, setSeconds] = useState(0)
  const [state, setState] = useState<'starting' | 'recording' | 'ready'>('starting')
  const rec = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const chunks = useRef<Blob[]>([])
  const started = useRef(0)
  const result = useRef<{ file: File; seconds: number } | null>(null)
  const want = useRef<'send' | 'discard' | 'hold'>('hold')
  const cb = useRef({ onSend, onCancel, toast })
  cb.current = { onSend, onCancel, toast }

  const release = () => {
    stream.current?.getTracks().forEach(t => t.stop())
    stream.current = null
  }

  useEffect(() => {
    let live = true
    const timer = setInterval(() => {
      if (!started.current) return
      const s = Math.floor((Date.now() - started.current) / 1000)
      setSeconds(Math.min(s, MAX_VOICE_SECONDS))
      if (s >= MAX_VOICE_SECONDS && rec.current?.state === 'recording') {
        want.current = 'hold'
        rec.current.stop()
      }
    }, 250)
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then(s => {
        if (!live) return s.getTracks().forEach(t => t.stop())
        stream.current = s
        const r = new MediaRecorder(s)
        rec.current = r
        r.ondataavailable = e => e.data?.size && chunks.current.push(e.data)
        r.onstop = () => {
          release()
          const secs = Math.max(1, Math.round((Date.now() - started.current) / 1000))
          if (want.current === 'discard' || !live) return
          const mime = (r.mimeType || chunks.current[0]?.type || 'audio/webm').split(';')[0]
          const ext = mime.includes('mp4') ? 'mp4' : mime.includes('ogg') ? 'ogg' : 'webm'
          const file = new File(chunks.current, `voice-note-${Date.now()}.${ext}`, { type: mime })
          result.current = { file, seconds: Math.min(secs, MAX_VOICE_SECONDS) }
          if (want.current === 'send') cb.current.onSend(file, result.current.seconds)
          else setState('ready')
        }
        r.start()
        started.current = Date.now()
        setState('recording')
      })
      .catch(() => {
        if (!live) return
        cb.current.toast.error('Microphone access was blocked. Allow it in the browser to record.')
        cb.current.onCancel()
      })
    return () => {
      live = false
      clearInterval(timer)
      want.current = 'discard'
      if (rec.current && rec.current.state !== 'inactive') rec.current.stop()
      release()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const discard = () => {
    want.current = 'discard'
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop()
    release()
    onCancel()
  }
  const send = () => {
    if (rec.current && rec.current.state === 'recording') {
      want.current = 'send'
      rec.current.stop()
    } else if (result.current) onSend(result.current.file, result.current.seconds)
  }

  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="Recording a voice note">
      <button type="button" aria-label="Discard recording" title="Discard" onClick={discard} className={`${round} text-foreground-secondary hover:bg-surface-secondary hover:text-red-600`}>
        <Trash2 className="h-5 w-5" aria-hidden />
      </button>
      <div className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-2xl bg-surface-secondary px-3.5 text-sm text-foreground">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full bg-red-500 ${state === 'recording' ? 'animate-pulse' : ''}`} aria-hidden />
        <span className="tabular-nums" role="timer" aria-label="Recording length">{clockTime(seconds)}</span>
        <span className="truncate text-xs text-foreground-muted">{state === 'starting' ? 'Waiting for the microphone' : seconds >= MAX_VOICE_SECONDS ? 'Reached the 5 minute limit' : state === 'ready' ? 'Ready to send' : 'Recording'}</span>
      </div>
      <button type="button" aria-label="Send voice note" title="Send voice note" disabled={state === 'starting'} onClick={send} className={`${round} bg-primary-500 text-white hover:bg-primary-600 disabled:bg-surface-secondary disabled:text-foreground-muted`}>
        <SendHorizontal className="h-5 w-5" aria-hidden />
      </button>
    </div>
  )
}
