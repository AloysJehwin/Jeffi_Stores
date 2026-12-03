import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const calls: { url: string; init?: RequestInit }[] = []
let settings = { retentionDays: 30, alertOnFailure: false, lastCleanupAt: null as string | null, lastCleanup: null as null | { runs: number; executions: number; at: string }, updatedBy: null, updatedAt: null }
let secrets: object[] = []

beforeEach(() => {
  calls.length = 0
  settings = { ...settings, lastCleanup: null }
  secrets = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const m = init?.method ?? 'GET'
      let body: unknown = {}
      if (url.endsWith('/settings') && m === 'GET') body = { settings }
      else if (url.endsWith('/settings') && m === 'PUT') body = { settings: { ...settings, ...JSON.parse(init!.body as string) } }
      else if (url.endsWith('/settings/cleanup')) {
        settings = { ...settings, lastCleanup: { runs: 4, executions: 2, at: '2026-12-02T10:00:00Z' } }
        body = { result: settings.lastCleanup }
      } else if (url.endsWith('/secrets') && m === 'GET') body = { secrets }
      else if (url.endsWith('/secrets') && m === 'POST') {
        secrets = [{ id: 's1', name: 'API_KEY', hint: '…cret', created_by: null, created_at: '2026-12-02T10:00:00Z', updated_at: '2026-12-02T10:00:00Z' }]
        body = { secret: secrets[0] }
      }
      return { ok: true, json: async () => body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

import WorkflowSettingsClient from '@controller/components/outreach/settings/WorkflowSettingsClient'

describe('WorkflowSettingsClient', () => {
  it('saves the retention days and the failure alert', async () => {
    render(<WorkflowSettingsClient />)
    const input = (await screen.findByLabelText(/Keep finished runs/)) as HTMLInputElement
    fireEvent.change(input, { target: { value: '90' } })
    fireEvent.click(screen.getByRole('switch', { name: 'Alert on every failed run' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'PUT')).toBe(true))
    expect(JSON.parse(calls.find(c => c.init?.method === 'PUT')!.init!.body as string)).toEqual({ retentionDays: 90, alertOnFailure: true })
  })

  it('cleans up now and shows the result', async () => {
    render(<WorkflowSettingsClient />)
    expect(await screen.findByText('No cleanup yet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clean up now' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete old runs now' }))
    expect(await screen.findByText(/removed 4 runs and 2 executions/)).toBeTruthy()
  })

  it('adds a secret in upper snake case and never shows its value', async () => {
    render(<WorkflowSettingsClient />)
    const name = (await screen.findByLabelText('Secret name')) as HTMLInputElement
    fireEvent.change(name, { target: { value: 'api key' } })
    expect(name.value).toBe('API_KEY')
    const value = screen.getByLabelText('Secret value') as HTMLInputElement
    fireEvent.change(value, { target: { value: 'sekret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save secret' }))
    expect(await screen.findByText('…cret')).toBeTruthy()
    expect(JSON.parse(calls.find(c => c.init?.method === 'POST' && c.url.endsWith('/secrets'))!.init!.body as string)).toEqual({ name: 'API_KEY', value: 'sekret' })
    expect(value.value).toBe('')
    expect(screen.queryByText('sekret')).toBeNull()
  })
})
