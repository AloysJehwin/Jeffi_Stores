import { useEffect, useRef } from 'react'
import { MAX_CHANGE_WISHES } from '@controller/lib/showcase-custom/switch'
import { WISH_LIMITS } from '@controller/lib/showcase-custom/wishes'
import type { CustomWishes } from '@controller/lib/showcase-custom/types'

// What the owner typed and has not sent yet, kept in this browser per site: a phone that turns, an app sent to the
// background or a reload loses nothing. Sent, it is cleared. A browser that keeps nothing (private mode) has none.

export interface WishesDraft {
  wishes: CustomWishes
  step: number
}

const wishesKey = (siteId: string) => `showcase-custom:wishes:${siteId}`
const changesKey = (siteId: string) => `showcase-custom:changes:${siteId}`

function read(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Full or blocked: the draft is only a help.
  }
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const texts = (v: unknown, count: number, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, count).map(x => x.slice(0, max)) : [])

export function readWishesDraft(siteId: string): WishesDraft | null {
  const d = read(wishesKey(siteId)) as { wishes?: Record<string, unknown>; step?: unknown } | null
  if (!d?.wishes || typeof d.wishes !== 'object') return null
  const w = d.wishes
  return {
    wishes: {
      text: text(w.text, WISH_LIMITS.text),
      looks: texts(w.looks, WISH_LIMITS.looks, 60),
      colours: texts(w.colours, WISH_LIMITS.colours, 7),
      likes: texts(w.likes, WISH_LIMITS.likes, WISH_LIMITS.url),
      must: text(w.must, WISH_LIMITS.must),
      mustNot: text(w.mustNot, WISH_LIMITS.mustNot),
      photos: texts(w.photos, WISH_LIMITS.photos, 2000),
    },
    step: Number.isInteger(d.step) && (d.step as number) >= 0 ? (d.step as number) : 0,
  }
}
export const writeWishesDraft = (siteId: string, draft: WishesDraft) => write(wishesKey(siteId), draft)
export const clearWishesDraft = (siteId: string) => write(wishesKey(siteId), null)

export function readChangesDraft(siteId: string): string[] | null {
  const list = texts(read(changesKey(siteId)), MAX_CHANGE_WISHES, 300)
  return list.length ? list : null
}
export const writeChangesDraft = (siteId: string, wishes: string[]) => write(changesKey(siteId), wishes)
export const clearChangesDraft = (siteId: string) => write(changesKey(siteId), null)

/** Runs `save` when the page goes to the background or away (another app, a closed tab, a phone that locks). */
export function useSaveOnLeave(save: () => void) {
  const latest = useRef(save)
  useEffect(() => {
    latest.current = save
  })
  useEffect(() => {
    const away = () => latest.current()
    const hidden = () => {
      if (document.visibilityState === 'hidden') away()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', away)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', away)
    }
  }, [])
}
