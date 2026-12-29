'use client'

import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { useTranslations } from 'next-intl'
import { Check, Link2 } from 'lucide-react'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { ap } from '@/lib/shared/admin-path'
import { useAnchors } from './AnchorProvider'
import { ownLabel } from './reveal'

/**
 * Copy-link button for a section title, shown on hover or focus of its `group/anchor` header (always on touch).
 * Renders nothing outside the shells or for a section the index doesn't know.
 */
export default function AnchorLink({ label }: { label?: string }) {
  return useAnchors().active ? <CopyAnchor label={label} /> : null
}

function CopyAnchor({ label }: { label?: string }) {
  const t = useTranslations('admin.kit')
  const host = useAdminHost()
  const { entryFor, reveal, say } = useAnchors()
  const ref = useRef<HTMLElement | null>(null)
  const keep = (el: HTMLElement | null) => {
    ref.current = el
  }
  const [text, setText] = useState(label ?? '')
  const [copied, setCopied] = useState(false)

  // A title that isn't a plain string: read it from the section.
  useEffect(() => {
    if (label) return setText(label)
    const box = ref.current?.closest('[data-anchor]')
    if (box) setText(ownLabel(box))
  }, [label])

  useEffect(() => {
    if (!copied) return
    const h = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(h)
  }, [copied])

  const entry = text ? entryFor(text) : null
  if (!entry) return <span ref={keep} hidden />
  const href = ap(entry.href, host)

  const copy = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    navigator.clipboard?.writeText(`${window.location.origin}${href}`).catch(() => {})
    window.history.replaceState(window.history.state, '', href)
    reveal(entry)
    setCopied(true)
    say(t('anchors.copied'))
  }

  return (
    <a
      ref={keep}
      href={href}
      onClick={copy}
      aria-label={t('anchors.copyLink', { label: entry.label })}
      title={t('anchors.copyLink', { label: entry.label })}
      className="ms-1.5 inline-flex h-5 w-5 items-center justify-center rounded align-middle max-md:relative max-md:hit-44 normal-case text-foreground-muted opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 group-hover/anchor:opacity-100 group-focus-within/anchor:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100"
    >
      {copied ? <Check aria-hidden className="h-3.5 w-3.5 text-green-600" /> : <Link2 aria-hidden className="h-3.5 w-3.5" />}
    </a>
  )
}
