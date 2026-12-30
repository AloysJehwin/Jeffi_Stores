'use client'

import { useCallback, useEffect, useRef } from 'react'
import { chatPath, wa } from '../api'

export const TYPING_EVERY_MS = 20_000

/** Tells the customer "typing…": one call on the first keystroke, then at most one per 20 s. */
export function useTypingPing(chatId: string, active: boolean) {
  const last = useRef(0)
  useEffect(() => {
    last.current = 0
  }, [chatId])
  return useCallback(() => {
    if (!active) return
    const now = Date.now()
    if (now - last.current < TYPING_EVERY_MS) return
    last.current = now
    void wa.api(chatPath(chatId, 'typing'), 'POST')
  }, [chatId, active])
}
