'use client'

import { useState, useRef, useEffect } from 'react'
import Popover from '@/components/ui/Popover'

interface TooltipProps {
  content: React.ReactNode
  children: React.ReactNode
  delay?: number
  position?: 'top' | 'bottom' | 'left' | 'right'
  maxWidth?: string
}

// The arrow sits on the popup's edge facing the trigger.
const ARROW_EDGE = {
  bottom: 'bottom-full border-x-transparent border-t-transparent border-b-zinc-800 dark:border-b-zinc-700',
  top: 'top-full border-x-transparent border-b-transparent border-t-zinc-800 dark:border-t-zinc-700',
  right: 'right-full border-t-transparent border-b-transparent border-l-transparent border-r-zinc-800 dark:border-r-zinc-700',
  left: 'left-full border-t-transparent border-b-transparent border-r-transparent border-l-zinc-800 dark:border-l-zinc-700',
} as const

export default function Tooltip({
  content,
  children,
  delay = 120,
  position = 'top',
  maxWidth = '220px',
}: TooltipProps) {
  const [visible, setVisible] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wrapRef = useRef<HTMLSpanElement>(null)
  // A finger on a button acts: its hint would stay on top of what the tap opens. On anything else a tap shows the hint.
  const tapped = useRef(false)

  function show() {
    if (tapped.current) return
    timer.current = setTimeout(() => setVisible(true), delay)
  }
  function hide() {
    if (timer.current) clearTimeout(timer.current)
    setVisible(false)
  }

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  return (
    <span
      ref={wrapRef}
      className="relative inline-flex"
      onPointerEnter={e => {
        if (e.pointerType === 'mouse') tapped.current = false
      }}
      onPointerDown={e => {
        tapped.current = e.pointerType === 'touch' && !!(e.target as Element).closest('button, a')
      }}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={() => {
        tapped.current = false
        hide()
      }}
    >
      {children}
      <Popover open={visible} anchor={wrapRef} placement={position} offset={8} as="span" role="tooltip" className="w-max pointer-events-none" style={{ maxWidth }}>
        {(side, arrow) => (
          <>
            <span className="block bg-zinc-800 dark:bg-zinc-700 text-white text-xs rounded-lg px-2.5 py-1.5 shadow-lg whitespace-normal leading-snug">
              {content}
            </span>
            <span
              className={`absolute border-4 ${ARROW_EDGE[side]}`}
              style={side === 'top' || side === 'bottom' ? { left: arrow, transform: 'translateX(-50%)' } : { top: arrow, transform: 'translateY(-50%)' }}
            />
          </>
        )}
      </Popover>
    </span>
  )
}
