'use client'

import { useEffect, useRef, useState } from 'react'
import { classifyText, needsTranslation } from '@/lib/support/lang-detect'
import { INBOX_BASE, type PersonMessage } from '@controller/lib/owner-support/inbox-types'

// Kept for the page's life, so a message is asked for once per language: its translation, or '' when it needs none.
// One that could not be translated is asked for again a minute later at the earliest.
const done = new Map<string, string>()
const asked = new Map<string, number>()
const BATCH = 40
const AGAIN_MS = 60_000

/** The text of a message of theirs that may need translating (the owner's or the lead's, never ours or a note). */
export function theirText(m: PersonMessage): string | null {
  if (m.owner) return m.owner.sender === 'owner' && m.owner.kind === 'message' ? m.owner.body || null : null
  const t = m.team
  return t && t.direction === 'in' && (t.kind === 'text' || t.kind === 'media') ? t.body || null : null
}

/** Their messages in the member's chat language: the held ones in another language go to the server, 40 at a time,
 *  and it pauses while the AI wallet is empty. Returns message id → translation. */
export function useTheirTranslations(personId: string | null, messages: PersonMessage[], lang: string): Record<string, string> {
  const [, setVersion] = useState(0)
  const paused = useRef(false)

  useEffect(() => {
    if (!personId || paused.current) return
    const todo = messages
      .filter(m => {
        const text = theirText(m)
        const key = `${lang}:${m.id}`
        return !!text && !m.id.startsWith('tmp') && !done.has(key) && (asked.get(key) ?? 0) < Date.now() - AGAIN_MS && needsTranslation(text, lang, classifyText(text))
      })
      .slice(-BATCH)
    if (!todo.length) return
    const keys = todo.map(m => `${lang}:${m.id}`)
    const now = Date.now()
    keys.forEach(k => asked.set(k, now))
    void (async () => {
      const r = await fetch(`${INBOX_BASE}/${personId}/translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang, ids: todo.map(m => m.id) }),
      }).catch(() => null)
      const d = r?.ok ? ((await r.json().catch(() => null)) as { translations?: Record<string, string>; skipped?: string[]; walletEmpty?: boolean } | null) : null
      for (const [id, text] of Object.entries(d?.translations ?? {})) done.set(`${lang}:${id}`, text)
      for (const id of d?.skipped ?? []) done.set(`${lang}:${id}`, '')
      if (d?.walletEmpty) paused.current = true
      setVersion(v => v + 1)
    })()
  }, [personId, messages, lang])

  const out: Record<string, string> = {}
  for (const m of messages) {
    const text = done.get(`${lang}:${m.id}`)
    if (text) out[m.id] = text
  }
  return out
}
