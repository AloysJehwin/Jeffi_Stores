import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
vi.mock('@/components/admin/kit/toast', async orig => ({ ...(await orig<any>()), useActionToast: () => (globalThis as any).__toast }))
import { stubFetch, toastStub } from './_setup'
import ClearChat from '@/components/team-hub/ClearChat'

beforeEach(() => { (globalThis as any).__toast = toastStub; vi.clearAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('asks first, and stays open with the reason when it was refused', async () => {
  const calls = stubFetch([['DELETE', { error: "Only the group's owner can" }, 403]])
  render(<ClearChat apiBase="/api/t" channelId="c1" name="Ops" canClearAll />)
  fireEvent.click(screen.getByRole('button', { name: /Delete chat content/ }))
  expect(screen.getByText(/The chat with Ops stays/)).toBeTruthy()
  expect(calls).toHaveLength(0)
  fireEvent.click(screen.getByRole('radio', { name: /Everything/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  await vi.waitFor(() => expect(toastStub.error).toHaveBeenCalledWith("Only the group's owner can"))
  expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy()
})
