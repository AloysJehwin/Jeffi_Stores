'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import Select from '@/components/ui/Select'

interface Props {
  onRecorded: (blob: Blob | null, durationSeconds: number) => void
  /** Called with the transcript of a finished recording; the audio is kept either way. */
  onTranscript?: (text: string) => void
}

// Optional spoken-language hints for Indian languages; Auto lets the provider detect.
// Each is [code sent, label key].
const LANGUAGES: [string, string][] = [
  ['', 'auto'],
  ['en-IN', 'en'],
  ['hi-IN', 'hi'],
  ['ta-IN', 'ta'],
  ['te-IN', 'te'],
  ['kn-IN', 'kn'],
  ['ml-IN', 'ml'],
  ['mr-IN', 'mr'],
  ['bn-IN', 'bn'],
  ['gu-IN', 'gu'],
  ['pa-IN', 'pa'],
]

// MediaRecorder -> Blob, attached as an audio note and transcribed through /api/staff/notes/transcribe.
export default function StaffVoiceMemo({ onRecorded, onTranscript }: Props) {
  const t = useTranslations('portal.staffNotes.voice')
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [language, setLanguage] = useState('')
  const [transcribing, setTranscribing] = useState(false)
  const [transcribed, setTranscribed] = useState(false)
  const blobRef = useRef<{ blob: Blob; duration: number } | null>(null)
  const recRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const startedAt = useRef(0)

  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    },
    [previewUrl]
  )

  // Left while recording: the microphone and the clock stop with the page.
  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current)
      const rec = recRef.current
      if (!rec || rec.state === 'inactive') return
      rec.onstop = null
      rec.stop()
      rec.stream.getTracks().forEach(t => t.stop())
    },
    []
  )

  async function start() {
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(
        m => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)
      )
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      chunksRef.current = []
      rec.ondataavailable = e => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop())
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' })
        const dur = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000))
        const url = URL.createObjectURL(blob)
        setPreviewUrl(url)
        onRecorded(blob, dur)
        blobRef.current = { blob, duration: dur }
        if (onTranscript) void transcribe()
      }
      rec.start()
      recRef.current = rec
      startedAt.current = Date.now()
      setSeconds(0)
      setRecording(true)
      timerRef.current = setInterval(() => setSeconds(s => s + 1), 1000)
    } catch {
      setError(t('micDenied'))
    }
  }

  async function transcribe() {
    const rec = blobRef.current
    if (!rec || !onTranscript) return
    setTranscribing(true)
    setTranscribed(false)
    setError('')
    try {
      const fd = new FormData()
      const ext = rec.blob.type.includes('mp4') ? 'm4a' : rec.blob.type.includes('ogg') ? 'ogg' : 'webm'
      fd.set('file', new File([rec.blob], `voice-memo.${ext}`, { type: rec.blob.type || 'audio/webm' }))
      fd.set('durationSeconds', String(rec.duration))
      if (language) fd.set('language', language)
      const res = await fetch('/api/staff/notes/transcribe', { method: 'POST', body: fd, credentials: 'include' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.text) {
        setError(data.error || t('transcribeFailed'))
        return
      }
      onTranscript(String(data.text))
      setTranscribed(true)
    } catch {
      setError(t('networkKept'))
    } finally {
      setTranscribing(false)
    }
  }

  function stop() {
    if (timerRef.current) clearInterval(timerRef.current)
    recRef.current?.stop()
    setRecording(false)
  }

  function discard() {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    setPreviewUrl(null)
    setSeconds(0)
    setError('')
    setTranscribed(false)
    blobRef.current = null
    onRecorded(null, 0)
  }

  const canRecord = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices

  if (!canRecord) return null

  return (
    <div className="rounded-xl border border-border-default p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{t('title')}</p>
          <p className="text-xs text-foreground-muted">
            {recording
              ? t('recording', { seconds })
              : previewUrl
                ? transcribing
                  ? t('transcribing', { seconds })
                  : transcribed
                    ? t('transcribed', { seconds })
                    : t('recorded', { seconds })
                : t('optional')}
          </p>
        </div>
        {!previewUrl && onTranscript && (
          <Select
            aria-label={t('language')}
            triggerClassName="flex items-center justify-between text-start min-h-control text-[16px] rounded-lg border border-border-secondary bg-surface-secondary px-2 py-1.5 md:min-h-0 sm:text-xs disabled:cursor-not-allowed disabled:opacity-50"
            value={language}
            onChange={setLanguage}
            // i18n-keys: portal.staffNotes.voice.languages.*
            options={LANGUAGES.map(([value, key]) => ({ value, label: t(`languages.${key}`) }))}
            disabled={recording}
          />
        )}
        {!previewUrl && (
          <button
            type="button"
            onClick={recording ? stop : start}
            className={`min-h-11 max-md:min-h-control px-4 py-2 rounded-xl text-sm font-semibold ${recording ? 'bg-red-600 text-white' : 'bg-surface-secondary text-foreground border border-border-secondary'}`}
          >
            {recording ? t('stop') : t('record')}
          </button>
        )}
      </div>
      {previewUrl && (
        <div className="mt-3 flex items-center gap-3">
          <audio controls src={previewUrl} className="h-9 min-w-0 flex-1" />
          {onTranscript && !transcribing && !transcribed && error && (
            <button type="button" onClick={() => void transcribe()} className="min-h-11 shrink-0 px-1 text-xs text-foreground hover:underline">
              {t('retry')}
            </button>
          )}
          <button type="button" onClick={discard} className="min-h-11 shrink-0 px-1 text-xs text-red-600 hover:underline">
            {t('discard')}
          </button>
        </div>
      )}
      {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
    </div>
  )
}
