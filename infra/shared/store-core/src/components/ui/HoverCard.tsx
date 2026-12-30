'use client'

import { useState, useRef, useEffect } from 'react'
import Popover from '@/components/ui/Popover'

interface HoverCardProps {
  trigger: React.ReactNode
  children: React.ReactNode
  delay?: number
  align?: 'left' | 'center' | 'right'
  side?: 'top' | 'bottom'
  width?: string
  estimatedHeight?: number
}

export default function HoverCard({
  trigger,
  children,
  delay = 150,
  align = 'left',
  side = 'bottom',
  width = '300px',
}: HoverCardProps) {
  const [visible, setVisible] = useState(false)
  const triggerRef = useRef<HTMLSpanElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  function show() {
    if (hideTimer.current) clearTimeout(hideTimer.current)
    timer.current = setTimeout(() => setVisible(true), delay)
  }
  function hide() {
    if (timer.current) clearTimeout(timer.current)
    hideTimer.current = setTimeout(() => setVisible(false), 80)
  }
  function cancelHide() {
    if (hideTimer.current) clearTimeout(hideTimer.current)
  }

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
      if (hideTimer.current) clearTimeout(hideTimer.current)
    },
    []
  )

  const placement = `${side}${align === 'left' ? '-start' : align === 'right' ? '-end' : ''}` as const

  const card = (
    <Popover
      open={visible}
      anchor={triggerRef}
      placement={placement}
      as="span"
      className="fixed"
      style={{ width, maxWidth: 'calc(100vw - 16px)' }}
      onMouseEnter={cancelHide}
      onMouseLeave={hide}
    >
      <span className="block bg-surface-elevated dark:bg-zinc-800 border border-border-default rounded-xl shadow-2xl overflow-hidden text-sm w-full">
        {children}
      </span>
    </Popover>
  )

  return (
    // Keyboard focus opens it too (a link inside the trigger), so the details are not hover-only.
    <span ref={triggerRef} className="relative inline-flex max-w-full min-w-0" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {trigger}
      {card}
    </span>
  )
}
