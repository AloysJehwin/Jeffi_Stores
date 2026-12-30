import { useCallback, useRef } from 'react'

/** Type-to-find in an open list: a short buffer that resets after 500ms. True when a label starts with it. */
export function useTypeahead(options: { label: string; disabled?: boolean }[], onPick: (idx: number) => void) {
  const bufRef = useRef('')
  const tRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  return useCallback(
    (key: string) => {
      if (key.length !== 1) return false
      bufRef.current += key.toLowerCase()
      if (tRef.current) clearTimeout(tRef.current)
      tRef.current = setTimeout(() => (bufRef.current = ''), 500)
      const idx = options.findIndex(o => !o.disabled && o.label.toLowerCase().startsWith(bufRef.current))
      if (idx >= 0) {
        onPick(idx)
        return true
      }
      return false
    },
    [options, onPick]
  )
}
