'use client'

import { useEffect } from 'react'
import { watchKeyboard } from '@/lib/client/keyboard'

/** Keeps the field being typed in above the phone's keyboard, on every page. */
export default function KeyboardRoom() {
  useEffect(() => watchKeyboard(), [])
  return null
}
