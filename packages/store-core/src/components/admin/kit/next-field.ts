import type { KeyboardEvent } from 'react'

/** Enter in a one-line field goes on to the field with this id, or closes the keyboard after the last one: a form that is
 * complete from the start would be sent half typed. It is sent by its button alone. */
export const nextField = (id?: string) => ({
  enterKeyHint: id ? ('next' as const) : ('done' as const),
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    e.preventDefault()
    if (id) document.getElementById(id)?.focus()
    else e.currentTarget.blur()
  },
})
