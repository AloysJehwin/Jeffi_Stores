'use client'

import { useEffect, useId, useRef, useState } from 'react'

const KEPT = 12

/**
 * What an AI pop-up has made while its field is on the page, and which of it is chosen. The pop-up stays mounted when
 * it closes, so what was paid for is there again the next time it opens.
 */
export function useMade<T>(open: boolean) {
  const [made, setMade] = useState<{ id: string; item: T }[]>([])
  const [fresh, setFresh] = useState(0)
  const [chosen, setChosen] = useState<string[]>([])
  const rounds = useRef(0)
  // Where news belongs: in the pop-up, or in a toast.
  const at = useRef<'open' | 'closed' | 'gone'>('closed')
  useEffect(() => {
    at.current = open ? 'open' : 'closed'
    return () => {
      at.current = 'gone'
    }
  }, [open])

  /** A finished round goes in front, and its first one is chosen. */
  const add = (items: T[]) => {
    const round = ++rounds.current
    setMade(old => [...items.map((item, i) => ({ id: `${round}-${i}`, item })), ...old].slice(0, KEPT))
    setFresh(items.length)
    setChosen([`${round}-0`])
  }
  return { made, fresh, chosen, setChosen, add, at }
}

/** Changes when the field has moved on to another record. A new one that gets its id on saving stays the same. */
export function useRecord(ref: string | undefined): number {
  const [record, setRecord] = useState({ ref, n: 0 })
  if (record.ref !== ref) setRecord({ ref, n: record.ref ? record.n + 1 : record.n })
  return record.n
}

/** The id for a pop-up's main button, and the focus around its rounds. `full`: it opens with something made or on its way. */
export function useMainButton(running: boolean, full = false): string {
  const id = useId()
  const ran = useRef(false)
  // The button pressed for a round went dead and lost the focus: the keyboard goes on from the main one.
  useEffect(() => {
    if (ran.current && !running && document.activeElement === document.body) document.getElementById(id)?.focus()
    ran.current = running
  }, [running, id])
  // The dialog would focus its first field, below the pictures, and scroll past them: its panel takes the focus first.
  const opensFull = useRef(full)
  useEffect(() => {
    if (!opensFull.current) return
    const t = setTimeout(() => document.getElementById(id)?.closest<HTMLElement>('[tabindex="-1"]')?.focus(), 0)
    return () => clearTimeout(t)
  }, [id])
  return id
}

/** A ref for a message that may appear above what is on screen. */
export const intoView = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' })
