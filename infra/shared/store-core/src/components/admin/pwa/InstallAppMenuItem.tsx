'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Download, Share } from 'lucide-react'

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
}

function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

function isIosSafari(): boolean {
  const ua = navigator.userAgent
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua)
}

/** "Install app" in the account menu: the browser's prompt on Chromium, a two-step hint on iOS Safari, else nothing. */
/** `compact`: a top-bar button (control height, natural width) instead of a full-width menu row. */
export default function InstallAppMenuItem({ className, compact }: { className?: string; compact?: boolean }) {
  const t = useTranslations('admin.core')
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null)
  const [ios, setIos] = useState(false)
  const [hint, setHint] = useState(false)

  useEffect(() => {
    if (isStandalone()) return
    setIos(isIosSafari())
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setPrompt(e as InstallPromptEvent)
    }
    const onInstalled = () => setPrompt(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (!prompt && !ios) return null

  const size = compact ? 'h-control w-auto whitespace-nowrap px-3' : 'min-h-[44px] w-full px-4'
  const base = `flex ${size} items-center gap-3 rounded-lg text-sm font-medium text-gray-300 hover:bg-white/10 hover:text-white ${className ?? ''}`

  if (prompt) {
    return (
      <button
        type="button"
        className={base}
        onClick={async () => {
          const event = prompt
          setPrompt(null)
          await event.prompt().catch(() => {})
        }}
      >
        <Download className="h-5 w-5" />
        {t('pwa.install.action')}
      </button>
    )
  }

  return (
    <div className="relative">
      <button type="button" className={base} aria-expanded={hint} onClick={() => setHint(v => !v)}>
        <Share className="h-5 w-5" />
        {t('pwa.install.iosAction')}
      </button>
      {hint && (
        <div role="note" className="mx-2 mb-2 rounded-lg bg-white/10 px-3 py-2 text-xs text-gray-200">
          <p>1. {t('pwa.install.iosStep1')}</p>
          <p className="mt-1">2. {t('pwa.install.iosStep2')}</p>
        </div>
      )}
    </div>
  )
}
