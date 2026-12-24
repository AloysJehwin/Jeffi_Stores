'use client'

import { useEffect, useState, type KeyboardEvent } from 'react'

// A phone or tablet keyboard: its return key writes a new line, and only the Send button sends.
const TOUCH = '(hover: none) and (pointer: coarse)'

/**
 * Enter in a chat box, as in Claude: with a hardware keyboard Enter sends and Shift+Enter starts a new line; on a
 * touch keyboard Enter is a new line. Never sends mid-composition (Hindi, Tamil and other input methods).
 */
export function useChatEnter(send: () => void) {
  const [touch, setTouch] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia?.(TOUCH)
    if (!mq) return
    const sync = () => setTouch(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])
  return {
    enterKeyHint: (touch ? 'enter' : 'send') as 'enter' | 'send',
    onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.nativeEvent.isComposing || e.keyCode === 229) return
      if (touch) return
      e.preventDefault()
      send()
    },
  }
}
