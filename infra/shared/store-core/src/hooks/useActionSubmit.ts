'use client'

import type { FormEvent } from 'react'
import { submittedData } from '@/lib/client/submitted-data'

const isRedirect = (err: unknown) => typeof (err as { digest?: unknown })?.digest === 'string' && (err as { digest: string }).digest.startsWith('NEXT_REDIRECT')

/**
 * A form sent through a server action that may throw. A failure calls onFail and keeps what was typed: a form's own
 * action prop would show the error page, and a caught one resets the fields. A redirect is rethrown; Next's app router
 * follows it from the unhandled rejection.
 */
export function useActionSubmit(action: (data: FormData) => Promise<unknown>, onFail: (err: unknown) => void) {
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = submittedData(e)
    try {
      await action(data)
    } catch (err) {
      if (isRedirect(err)) throw err
      onFail(err)
    }
  }
  return { submit }
}
