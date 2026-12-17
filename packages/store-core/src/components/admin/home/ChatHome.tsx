'use client'

import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Sparkles } from 'lucide-react'
import HomeAgentBox from './HomeAgentBox'

// The chat-first start page both panels share: mark, greeting with a gradient name, the day line, the composer
// with prompt cards, glance pills and shortcuts, in one screen that never scrolls. The caller supplies the words,
// links and numbers; the first message folds the start content away (HomeAgentBox).

const FILL = '100dvh - 3rem - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px)'

/** Space a banner above the Home takes inside <main> (the controller's GitHub notice, say), so the Home still fits. */
function useOffsetInMain() {
  const ref = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState(0)
  useEffect(() => {
    const el = ref.current
    const main = el?.closest('main')
    if (!el || !main) return
    const measure = () => setOffset(Math.max(0, Math.round(el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop)))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(main)
    return () => ro.disconnect()
  }, [])
  return { ref, style: offset ? { height: `calc(${FILL} - ${offset}px)` } : undefined }
}

interface Props {
  /** The greeting split around the name ("Good morning, " + name + ""). */
  before: string
  name: string
  after: string
  /** The day line's content (text and links). */
  brief: ReactNode
  /** Prompt cards (HomePrompts or the panel's own), shown above the composer on a phone and below it from md up. */
  cards: ReactNode
  /** Glance pills and shortcuts, under the composer. */
  extras: ReactNode
  /** With the assistant off: what takes the cards' and pills' place under the start content. */
  fallback?: ReactNode
  /** The assistant is on (default); off draws `fallback` instead of the composer. */
  enabled?: boolean
  /** Passed to the composer box: full-agent link, approvals gate, hint. */
  box?: Pick<ComponentProps<typeof HomeAgentBox>, 'fullHref' | 'plain' | 'placeholder'>
}

export default function ChatHome({ before, name, after, brief, cards, extras, fallback, enabled = true, box }: Props) {
  const fit = useOffsetInMain()
  const start = (
    <div className="flex flex-col items-center px-4 pb-4 pt-5 text-center md:px-0 md:pb-6 md:pt-0">
      <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 via-fuchsia-500 to-orange-400 [@media(max-height:760px)]:hidden">
        <Sparkles className="h-5 w-5 text-white" aria-hidden="true" />
      </span>
      <h1 className="text-balance text-2xl font-semibold tracking-tight text-foreground md:text-4xl">
        {before}
        <span className="bg-gradient-to-r from-violet-600 via-fuchsia-600 to-orange-600 bg-clip-text text-transparent dark:from-violet-300 dark:via-fuchsia-300 dark:to-orange-300">{name}</span>
        {after}
      </h1>
      <p data-tour="home.brief" className="mt-2 text-sm text-foreground-secondary md:text-base">
        {brief}
      </p>
    </div>
  )

  const glows = (
    <>
      <div aria-hidden="true" className="pointer-events-none absolute -left-32 -top-32 -z-10 h-[28rem] w-[28rem] rounded-full bg-violet-400/20 blur-3xl dark:bg-violet-500/15" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -right-32 -z-10 h-[28rem] w-[28rem] rounded-full bg-orange-300/20 blur-3xl dark:bg-fuchsia-500/10" />
    </>
  )
  const root = 'relative isolate h-[calc(100dvh-3rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] overflow-hidden'
  const column = 'mx-auto flex h-full w-full flex-col motion-safe:animate-fade-in-up'

  if (!enabled) {
    return (
      <div ref={fit.ref} style={fit.style} className={root}>
        {glows}
        <div className={`${column} max-w-[44rem] justify-center overflow-y-auto py-4`}>
          {start}
          {fallback}
        </div>
      </div>
    )
  }

  return (
    <div ref={fit.ref} style={fit.style} className={root}>
      {glows}
      <div className={column}>
        <HomeAgentBox start={start} cards={<div data-tour="home.chips" className="pt-3 md:pt-4">{cards}</div>} extras={extras} {...box} />
      </div>
    </div>
  )
}
