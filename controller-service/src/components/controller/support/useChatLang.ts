'use client'

import { useCallback, useSyncExternalStore } from 'react'
import { useLocale } from 'next-intl'
import { isSupportLanguage } from '@/lib/support/types'

// The member's chat language, kept on this device (no account setting); the app's language until they pick one.
const KEY = 'support-chat-lang'
const listeners = new Set<() => void>()

function read(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  const other = (e: StorageEvent) => e.key === KEY && fn()
  window.addEventListener('storage', other)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('storage', other)
  }
}

export function useChatLang(): [string, (lang: string) => void] {
  const locale = useLocale()
  const saved = useSyncExternalStore(subscribe, read, () => null)
  const set = useCallback((lang: string) => {
    try {
      localStorage.setItem(KEY, lang)
    } catch {}
    listeners.forEach(fn => fn())
  }, [])
  const lang = saved && isSupportLanguage(saved) ? saved : isSupportLanguage(locale) ? locale : 'en'
  return [lang, set]
}
