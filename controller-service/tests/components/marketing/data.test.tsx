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

import DatasetNewClient from '@controller/app/(controller)/controller/marketing/campaigns/DatasetNewClient'
import DatasetClient from '@controller/app/(controller)/controller/marketing/campaigns/DatasetClient'

const API = '/api/controller/marketing/campaigns'
const meta = { datasets: [], platform: { kinds: {}, lists: [{ id: 'l1', name: 'Hardware shops', row_count: 40 }] }, sheet: { connected: true, serviceAccountEmail: 'sync@jeffi.iam' } }
const preview = {
  headers: ['Name', 'Email', 'Plan Interest'], mapping: { name: 'Name', email: 'Email' }, total: 2, valid: 2, invalid: 0, duplicates: 0, suppressed: 0,
  rows: [{ row: 2, name: 'Asha Verma', email: 'asha@x.co', phone: null, company: null, city: null, email_valid: true, phone_valid: false, consent: 'unknown' }], errors: [],
}

beforeEach(() => {
  h.canWrite = true
  h.push.mockReset()
  h.showToast.mockReset()
  h.showConfirm.mockReset().mockResolvedValue(true)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('DatasetNewClient', () => {
  it('previews an uploaded file, shows the mapping and creates the dataset', async () => {
    const calls = stubApi(c => {
      if (c.url === `${API}/datasets` && c.method === 'GET') return { json: meta }
      if (c.url === `${API}/datasets/preview`) return { json: { preview } }
      if (c.url === `${API}/datasets` && c.method === 'POST') return { status: 201, json: { dataset: { id: 'd1' }, sync: { total: 2 } } }
    })
    render(<DatasetNewClient />)
    fireEvent.change(field('Name'), { target: { value: 'Chennai leads' } })
    const file = new File(['Name,Email\nAsha,asha@x.co'], 'leads.csv', { type: 'text/csv' })
    fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } })
    expect((await screen.findAllByText('Asha Verma')).length).toBeGreaterThan(0)
    expect(screen.getByText('{plan_interest}')).toBeTruthy()
    const sent = calls.find(c => c.url === `${API}/datasets/preview`)!.body as FormData
    expect((sent.get('file') as File).name).toBe('leads.csv')
    fireEvent.click(screen.getByRole('button', { name: 'Create dataset' }))
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/marketing/campaigns/data/d1'))
    const created = calls.find(c => c.url === `${API}/datasets` && c.method === 'POST')!.body as FormData
    expect(created.get('name')).toBe('Chennai leads')
    expect(JSON.parse(String(created.get('mapping')))).toEqual({ name: 'Name', email: 'Email' })
  })

  it('previews platform data from an outreach list', async () => {
    const calls = stubApi(c => {
      if (c.url === `${API}/datasets` && c.method === 'GET') return { json: meta }
      if (c.url === `${API}/datasets/preview`) return { json: { preview } }
    })
    render(<DatasetNewClient />)
    fireEvent.click(screen.getByRole('button', { name: 'Platform data' }))
    fireEvent.change(field('Name'), { target: { value: 'Outreach' } })
    fireEvent.change(field('Platform data'), { target: { value: 'outreach' } })
    await screen.findByText('Hardware shops')
    fireEvent.change(field('Outreach list'), { target: { value: 'l1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    await screen.findByText('Column mapping')
    expect(calls.find(c => c.url === `${API}/datasets/preview`)?.body).toMatchObject({ source: 'platform', kind: 'outreach', listId: 'l1', name: 'Outreach', default_consent: 'unknown' })
  })

  it('shows the share address for a Google Sheet and reports a failed read', async () => {
    stubApi(c => {
      if (c.url === `${API}/datasets` && c.method === 'GET') return { json: meta }
      if (c.url === `${API}/datasets/preview`) return { status: 400, json: { error: 'Share the sheet first' } }
    })
    render(<DatasetNewClient />)
    fireEvent.click(screen.getByRole('button', { name: 'Google Sheet' }))
    expect(await screen.findByText('Share the sheet with sync@jeffi.iam (Viewer is enough).')).toBeTruthy()
    fireEvent.change(field('Name'), { target: { value: 'Sheet' } })
    fireEvent.change(field('Sheet link'), { target: { value: 'https://docs.google.com/spreadsheets/d/abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(await screen.findByText('Share the sheet first')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Create dataset' }).hasAttribute('disabled')).toBe(true)
  })
})

describe('DatasetClient', () => {
  const dataset = {
    id: 'd1', name: 'Chennai leads', source: 'upload', source_ref: { fileName: 'leads.csv' }, mapping: { name: 'Name', email: 'Email' }, columns: ['Name', 'Email'],
    default_consent: 'unknown', auto_sync: false, row_count: 1, last_synced_at: null, last_sync: null, created_at: '2026-12-15T00:00:00Z', updated_at: '2026-12-15T00:00:00Z',
  }
  const contact = { id: 'k1', dataset_id: 'd1', name: 'Asha Verma', email: 'asha@x.co', phone: null, company: 'Asha Hardware', city: 'Chennai', tags: ['hardware'], fields: {}, email_valid: true, phone_valid: false, consent: 'unknown', source_row: 2, manual: false, updated_at: '' }
  const answer = (c: { url: string; method: string }) => {
    if (c.url.startsWith(`${API}/datasets/d1?`)) return { json: { dataset, contacts: { rows: [contact], total: 1 } } }
    if (c.url === `${API}/datasets/d1/rows` && c.method === 'POST') return { status: 201, json: { contact: { ...contact, id: 'k2' } } }
    if (c.url === `${API}/datasets/d1` && c.method === 'DELETE') return { json: { ok: true } }
  }

  it('adds a contact by hand', async () => {
    const calls = stubApi(answer)
    render(<DatasetClient id="d1" />)
    expect(await screen.findByText('asha@x.co')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add contact' }))
    const editor = screen.getByRole('button', { name: 'Save' }).closest('div.rounded-lg') as HTMLElement
    fireEvent.change(field('Email', editor), { target: { value: 'new@x.co' } })
    fireEvent.change(field('Name', editor), { target: { value: 'Ravi' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some(c => c.url === `${API}/datasets/d1/rows` && c.method === 'POST')).toBe(true))
    expect(calls.find(c => c.method === 'POST')!.body).toMatchObject({ name: 'Ravi', email: 'new@x.co', consent: 'unknown' })
  })

  it('deletes the dataset after confirming', async () => {
    const calls = stubApi(answer)
    render(<DatasetClient id="d1" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete dataset' }))
    await waitFor(() => expect(h.push).toHaveBeenCalledWith('/marketing/campaigns?tab=data'))
    expect(calls.some(c => c.method === 'DELETE')).toBe(true)
  })

  it('shows contacts without edit controls to readers', async () => {
    h.canWrite = false
    stubApi(answer)
    render(<DatasetClient id="d1" />)
    await screen.findByText('asha@x.co')
    expect(screen.queryByRole('button', { name: 'Add contact' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete dataset' })).toBeNull()
  })
})
