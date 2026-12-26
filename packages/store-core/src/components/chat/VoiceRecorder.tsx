'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'

// The server remuxes webm/opus into an OGG voice note; mp4 is the Safari fallback.
const MIMES = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4']
const EXT: Record<string, string> = { 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/webm': 'webm' }
const MAX_SECONDS = 900

/** The best recording format the browser supports (ogg/opus, else webm/opus, else mp4), or null. */
export function pickVoiceMime(isSupported: (m: string) => boolean = m => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)): string | null {
  return MIMES.find(isSupported) ?? null
}

export const voiceSupported = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined' && pickVoiceMime() !== null

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** Replaces the input row while a voice note is being recorded: timer, cancel, stop. */
export default function VoiceRecorder({ onDone, onCancel }: { onDone: (file: File) => void; onCancel: (reason?: string) => void }) {
  const t = useTranslations('ui.chat.voice')
  const [secs, setSecs] = useState(0)
  const rec = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const chunks = useRef<Blob[]>([])
  const keep = useRef(true)
  const done = useRef(onDone)
  const cancel = useRef(onCancel)
  done.current = onDone
  cancel.current = onCancel

  useEffect(() => {
    let dead = false
    const mime = pickVoiceMime()
    if (!mime) {
      cancel.current(t('unsupported'))
      return
    }
    navigator.mediaDevices
      .getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
      .then(s => {
        if (dead) return s.getTracks().forEach(track => track.stop())
        stream.current = s
        const r = new MediaRecorder(s, { mimeType: mime })
        rec.current = r
        r.ondataavailable = e => e.data.size && chunks.current.push(e.data)
        r.onstop = () => {
          s.getTracks().forEach(track => track.stop())
          if (!keep.current) return
          const base = mime.split(';')[0]
          const blob = new Blob(chunks.current, { type: base })
          if (blob.size) done.current(new File([blob], `voice-note-${Date.now()}.${EXT[base] ?? 'ogg'}`, { type: base }))
          else cancel.current()
        }
        r.start()
      })
      .catch(() => !dead && cancel.current(t('allowMicrophone')))
    return () => {
      dead = true
      keep.current = false
      if (rec.current && rec.current.state !== 'inactive') rec.current.stop()
      stream.current?.getTracks().forEach(track => track.stop())
    }
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setSecs(x => x + 1), 1000)
    return () => clearInterval(timer)
  }, [])

  const stop = () => {
    keep.current = true
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop()
  }
  useEffect(() => {
    if (secs >= MAX_SECONDS) stop()
  }, [secs])

  return (
    <div className="flex items-center gap-2 h-10" role="status" aria-label={t('recordingLabel')}>
      <button
        type="button"
        onClick={() => {
          keep.current = false
          if (rec.current && rec.current.state !== 'inactive') rec.current.stop()
          cancel.current()
        }}
        title={t('cancel')}
        aria-label={t('cancel')}
        className="shrink-0 h-10 max-md:h-control w-10 max-md:w-control rounded-full flex items-center justify-center text-red-500 hover:bg-surface-secondary"
      >
        <Trash2 className="w-5 h-5" />
      </button>
      <span className="flex-1 flex items-center gap-2 text-sm text-foreground">
        <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
        {t('recording')} <span className="tabular-nums text-foreground-muted">{clock(secs)}</span>
      </span>
      <button type="button" onClick={stop} aria-label={t('stopAndAttach')} title={t('stopAndAttach')} className="shrink-0 h-10 max-md:h-control w-10 max-md:w-control rounded-full bg-primary-500 hover:bg-primary-600 text-white flex items-center justify-center">
        <Check className="w-[18px] h-[18px]" />
      </button>
    </div>
  )
}
