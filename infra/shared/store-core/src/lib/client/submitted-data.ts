import type { FormEvent } from 'react'

/** What a form sends, the pressed button's name and value included: FormData(form) alone leaves them out. */
export function submittedData(e: FormEvent<HTMLFormElement>): FormData {
  const data = new FormData(e.currentTarget)
  const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
  if (button?.name && button.value) data.set(button.name, button.value)
  return data
}
