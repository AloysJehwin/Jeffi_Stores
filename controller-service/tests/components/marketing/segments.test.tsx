import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { field, stubApi } from './helpers'

const h = vi.hoisted(() => ({ push: vi.fn(), canWrite: true, showToast: vi.fn(), showConfirm: vi.fn(async () => true) }))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<any>()),
  useRouter: () => ({ push: h.push, replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/marketing/campaigns',
}))
vi.mock('@/contexts/ToastContext', async importOriginal => ({ ...(await importOriginal<any>()), useToast: () => ({ showToast: h.showToast, showConfirm: h.showConfirm }) }))
vi.mock('@/contexts/AdminScopesContext', async importOriginal => ({ ...(await importOriginal<any>()), useCanWrite: () => h.canWrite }))
vi.mock('@/components/admin/AdminSelect', async () => ({ default: (await import('./helpers')).SelectMock }))

import SegmentEditorClient from '@controller/app/(controller)/controller/marketing/campaigns/SegmentEditorClient'

const API = '/api/controller/marketing/campaigns'
const catalog = { datasets: [{ id: 'd1', name: 'Leads', row_count: 3 }], custom: [{ key: 'plan', count: 2, samples: ['pro'] }], tags: [], cities: [{ city: 'Chennai', count: 2 }] }
const stats = { total: 3, email: 3, phone: 0, opted_in: 1, opted_out: 0, suppressed: 0, sample: [{ id: 'k1', dataset_id: 'd1', name: 'Asha Verma', email: 'asha@x.co', phone: null, company: null, city: 'Chennai', tags: [], consent: 'unknown', email_valid: true, phone_valid: false }] }

beforeEach(() => {
  h.canWrite = true
  h.push.mockReset()
  h.showToast.mockReset()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const previews = (calls: { url: string }[]) => calls.filter(c => c.url.startsWith(`${API}/segments/preview?`)).map(c => new URL(c.url, 'http://x').searchParams)

describe('SegmentEditorClient', () => {
  it('counts the audience as datasets and conditions change, then saves', async () => {
    const calls = stubApi(c => {
      if (c.url.startsWith(`${API}/segments/preview?`)) return { json: { stats } }
      if (c.url.startsWith(`${API}/segments?`)) return { json: { segments: [], catalog } }
      if (c.url === `${API}/segments` && c.method === 'POST') return { status: 201, json: { segment: { id: 'g1' } } }
    })
    render(<SegmentEditorClient />)
    expect(await screen.findByText('Asha Verma')).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Leads · 3' }))
    await waitFor(() => expect(previews(calls).some(p => p.get('datasets') === 'd1')).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Add condition' }))
    await waitFor(() => expect(previews(calls).some(p => JSON.parse(p.get('rules')!).conditions.length === 1)).toBe(true))
    fireEvent.change(screen.getByLabelText('Field'), { target: { value: 'fields.plan' } })
    fireEvent.change(screen.getByLabelText('Value'), { target: { value: 'pro' } })
    fireEvent.change(field('Name'), { target: { value: 'Pro prospects' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save segment' }))
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/marketing/campaigns/segments/g1'))
    expect(calls.find(c => c.method === 'POST')!.body).toEqual({
      name: 'Pro prospects', description: '', dataset_ids: ['d1'], rules: { match: 'all', conditions: [{ field: 'fields.plan', op: 'eq', value: 'pro' }] },
    })
  })

  it('turns a description into conditions with AI', async () => {
    const calls = stubApi(c => {
      if (c.url.startsWith(`${API}/segments/preview?`)) return { json: { stats } }
      if (c.url.startsWith(`${API}/segments?`)) return { json: { segments: [], catalog } }
      if (c.url === `${API}/ai`) return { json: { result: { name: 'Chennai', rules: { match: 'all', conditions: [{ field: 'city', op: 'eq', value: 'Chennai' }] }, explanation: 'Contacts whose city is Chennai.' } } }
    })
    render(<SegmentEditorClient />)
    fireEvent.change(await screen.findByLabelText('Describe the audience'), { target: { value: 'people in Chennai' } })
    fireEvent.click(screen.getByRole('button', { name: 'Suggest conditions' }))
    expect(await screen.findByText('Contacts whose city is Chennai.')).toBeTruthy()
    expect(calls.find(c => c.url === `${API}/ai`)?.body).toEqual({ task: 'audience', prompt: 'people in Chennai', dataset_ids: [] })
    expect(field('Name').value).toBe('Chennai')
    expect((screen.getByLabelText('Value') as HTMLInputElement).value).toBe('Chennai')
  })

  it('shows a rule error from the preview and loads an existing segment read-only for readers', async () => {
    h.canWrite = false
    stubApi(c => {
      if (c.url.startsWith(`${API}/segments/preview?`)) return { status: 400, json: { error: 'Give a value for city' } }
      if (c.url.startsWith(`${API}/segments?`)) return { json: { segments: [], catalog } }
      if (c.url === `${API}/segments/g1`) return { json: { segment: { id: 'g1', name: 'Chennai', description: null, dataset_ids: [], rules: { match: 'all', conditions: [{ field: 'city', op: 'eq', value: '' }] } } } }
    })
    render(<SegmentEditorClient id="g1" />)
    expect(await screen.findByText('Give a value for city')).toBeTruthy()
    expect(field('Name').disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Save segment' })).toBeNull()
  })
})
