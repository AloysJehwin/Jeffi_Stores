import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useActionSubmit } from '@/hooks/useActionSubmit'

// A form sent through a server action that may throw: a failure is answered in place and the fields keep what was
// typed; a redirect is handed on (Next's app router follows it from the unhandled rejection).

let sent: Promise<void> | undefined

function Form({ action, onFail }: { action: (data: FormData) => Promise<unknown>; onFail: (err: unknown) => void }) {
  const { submit } = useActionSubmit(action, onFail)
  return (
    <form
      onSubmit={e => {
        sent = submit(e)
        sent.catch(() => {})
      }}
    >
      <input name="code" aria-label="code" defaultValue="" />
      <button type="submit" name="intent" value="publish">
        Save
      </button>
    </form>
  )
}

async function send(action: (data: FormData) => Promise<unknown>) {
  const onFail = vi.fn()
  render(<Form action={action} onFail={onFail} />)
  fireEvent.change(screen.getByLabelText('code'), { target: { value: 'SAVE10' } })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  })
  return { onFail, done: sent!.then(() => 'done', err => err) }
}

afterEach(() => {
  cleanup()
  sent = undefined
})

describe('useActionSubmit', () => {
  it('sends the typed fields and the pressed button', async () => {
    const action = vi.fn(async (_data: FormData) => {})
    const { onFail, done } = await send(action)
    expect(await done).toBe('done')
    const data = action.mock.calls[0][0]
    expect(data.get('code')).toBe('SAVE10')
    expect(data.get('intent')).toBe('publish')
    expect(onFail).not.toHaveBeenCalled()
  })

  it('answers a failure in place and keeps what was typed', async () => {
    const refused = new Error('Coupon code exists')
    const { onFail, done } = await send(async () => {
      throw refused
    })
    expect(await done).toBe('done')
    expect(onFail).toHaveBeenCalledWith(refused)
    expect((screen.getByLabelText('code') as HTMLInputElement).value).toBe('SAVE10')
  })

  it('hands a redirect on instead of calling it a failure', async () => {
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;push;/admin/coupons;307;' })
    const { onFail, done } = await send(async () => {
      throw redirect
    })
    expect(await done).toBe(redirect)
    expect(onFail).not.toHaveBeenCalled()
  })
})
