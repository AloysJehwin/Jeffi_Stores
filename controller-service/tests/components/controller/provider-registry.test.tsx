import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import ProviderRegistry from '@controller/components/controller/registry/ProviderRegistry'
import ProviderDialog from '@controller/components/controller/registry/ProviderDialog'
import ModelsEditor, { modelsBody } from '@controller/components/controller/registry/ModelsEditor'
import { HealthBadge, KeysList } from '@controller/components/controller/registry/parts'

const row = (o: Record<string, unknown> = {}) => ({
  id: '11111111-2222-4333-8444-555555555555', kind: 'ai', slug: 'openrouter', label: 'OpenRouter', adapter: 'openai_compatible',
  baseUrl: 'https://openrouter.ai/api/v1', config: {}, credentials: { api_key: 'PROVIDER_OPENROUTER_API_KEY' }, enabled: true, priority: 50,
  builtin: false, health: { status: null, detail: null, checkedAt: null },
  models: [{ modelId: 'meta/llama-4', label: 'Llama 4', capabilities: ['text'], defaultFor: ['text'], enabled: true, sort: 0, config: {}, costs: { token_1k_in: 0.02 } }],
  secrets: [{ field: 'api_key', env: 'PROVIDER_OPENROUTER_API_KEY', set: false }],
  live: { configured: false, missing: ['PROVIDER_OPENROUTER_API_KEY'], capabilities: ['text'] }, updatedBy: null, updatedAt: '2026-12-17T00:00:00.000Z', ...o,
})
const claude = row({
  id: '11111111-2222-4333-8444-666666666666', slug: 'anthropic', label: 'Claude', adapter: 'builtin', builtin: true, baseUrl: null, credentials: {},
  priority: 10, secrets: [], models: [], health: { status: 'ok', detail: 'ok', checkedAt: '2026-12-16T10:00:00.000Z' },
  live: { configured: true, missing: [], capabilities: ['text', 'vision'] },
})
const payload = (o: Record<string, unknown> = {}) => ({ providers: [claude, row()], gateway: { reachable: true, loadedAt: null }, ...o })

type Call = { url: string; init?: RequestInit }
let calls: Call[]
const stub = (handler: (url: string, init?: RequestInit) => { ok: boolean; body: unknown }) => {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const r = handler(url, init)
    return { ok: r.ok, json: async () => r.body }
  }))
}
const sent = (c: Call) => JSON.parse(String(c.init?.body))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ProviderRegistry', () => {
  it('lists providers in order with key names and their state, never a value', async () => {
    stub(() => ({ ok: true, body: payload() }))
    render(<ProviderRegistry kind="ai" canWrite />)
    expect(await screen.findByText('OpenRouter')).toBeTruthy()
    expect(calls[0].url).toBe('/api/controller/providers/registry?kind=ai')
    expect(screen.getByText('PROVIDER_OPENROUTER_API_KEY')).toBeTruthy()
    expect(screen.getByText('missing')).toBeTruthy()
    expect(screen.getByText('Test passed')).toBeTruthy()
    expect(screen.getByText('Coded')).toBeTruthy()
    expect(screen.getAllByRole('textbox').length).toBe(1)
  })

  it('warns when the gateway is down', async () => {
    stub(() => ({ ok: true, body: payload({ gateway: { reachable: false, loadedAt: null } }) }))
    render(<ProviderRegistry kind="ai" canWrite />)
    expect(await screen.findByText(/The AI gateway did not answer/)).toBeTruthy()
  })

  it('switches, tests and reorders through the API', async () => {
    stub((url) => ({ ok: true, body: url.endsWith('/test') ? { ok: true, message: 'OpenRouter answered' } : payload() }))
    render(<ProviderRegistry kind="ai" canWrite />)
    await screen.findByText('OpenRouter')
    fireEvent.click(screen.getByRole('switch', { name: 'Use OpenRouter' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'PATCH')).toBe(true))
    expect(sent(calls.find(c => c.init?.method === 'PATCH')!)).toEqual({ enabled: false })
    // The row's buttons rest while the switch is being saved.
    await waitFor(() => expect((screen.getByRole('button', { name: 'Test OpenRouter' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Test OpenRouter' }))
    expect(await screen.findByText('OpenRouter answered')).toBeTruthy()
    await waitFor(() => expect((screen.getByRole('button', { name: 'Try OpenRouter earlier' }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Try OpenRouter earlier' }))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/reorder'))).toBe(true))
    expect(sent(calls.find(c => c.url.endsWith('/reorder'))!)).toEqual({ kind: 'ai', ids: [row().id, claude.id] })
  })

  it('filters by search and offers no reordering while filtered', async () => {
    stub(() => ({ ok: true, body: payload() }))
    render(<ProviderRegistry kind="ai" canWrite />)
    await screen.findByText('OpenRouter')
    fireEvent.change(screen.getByRole('textbox', { name: 'Search providers or models' }), { target: { value: 'llama' } })
    expect(screen.queryByText('Claude')).toBeNull()
    expect(screen.getByText('OpenRouter')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Try OpenRouter earlier' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    expect(await screen.findByText('Status')).toBeTruthy()
  })

  it('removes a custom provider after confirming; a coded one has no remove', async () => {
    stub(() => ({ ok: true, body: payload() }))
    render(<ProviderRegistry kind="ai" canWrite />)
    await screen.findByText('OpenRouter')
    expect(screen.queryByRole('button', { name: 'Remove Claude' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove OpenRouter' }))
    expect(await screen.findByText('Remove OpenRouter?')).toBeTruthy()
  })

  it('is read-only without the write scope', async () => {
    stub(() => ({ ok: true, body: payload() }))
    render(<ProviderRegistry kind="ai" canWrite={false} />)
    await screen.findByText('OpenRouter')
    expect(screen.queryByRole('button', { name: 'Add provider' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Test OpenRouter' })).toBeNull()
    expect((screen.getByRole('switch', { name: 'Use OpenRouter' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('offers no add button for WhatsApp, which has no generic adapter', async () => {
    stub(() => ({ ok: true, body: { providers: [], gateway: { reachable: false, loadedAt: null } } }))
    render(<ProviderRegistry kind="whatsapp" canWrite />)
    expect(await screen.findByText('No providers of this kind yet.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Add provider' })).toBeNull()
  })
})

describe('ProviderDialog', () => {
  it('adds an AI provider with the env var name of its key and its models', async () => {
    stub(() => ({ ok: true, body: { provider: row() } }))
    const onSaved = vi.fn()
    render(<ProviderDialog kind="ai" provider={null} onClose={() => {}} onSaved={onSaved} />)
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'OpenRouter' } })
    fireEvent.change(screen.getByLabelText(/^Slug/), { target: { value: 'OpenRouter' } })
    fireEvent.change(screen.getByLabelText(/^Base URL/), { target: { value: 'https://openrouter.ai/api/v1' } })
    fireEvent.change(screen.getByLabelText(/^Key env var/), { target: { value: 'provider_openrouter_api_key' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add model' }))
    fireEvent.change(screen.getByLabelText(/^Model id/), { target: { value: 'meta/llama-4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const body = sent(calls[0])
    expect(calls[0].url).toBe('/api/controller/providers/registry')
    expect(body).toMatchObject({ kind: 'ai', slug: 'openrouter', adapter: 'openai_compatible', credentials: { api_key: 'PROVIDER_OPENROUTER_API_KEY' } })
    expect(body.models[0]).toMatchObject({ modelId: 'meta/llama-4', capabilities: ['text'] })
  })

  it('tests an unsaved AI draft on the gateway', async () => {
    stub(() => ({ ok: true, body: { ok: false, message: 'PROVIDER_OPENROUTER_API_KEY unset' } }))
    render(<ProviderDialog kind="ai" provider={row() as any} onClose={() => {}} onSaved={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    expect(await screen.findByText('PROVIDER_OPENROUTER_API_KEY unset')).toBeTruthy()
    expect(calls[0].url).toBe('/api/controller/providers/registry/test')
    expect(sent(calls[0])).toMatchObject({ kind: 'ai', slug: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1' })
  })

  it('edits a coded provider without endpoint or key fields', async () => {
    stub(() => ({ ok: true, body: { provider: claude } }))
    const onSaved = vi.fn()
    render(<ProviderDialog kind="ai" provider={claude as any} onClose={() => {}} onSaved={onSaved} />)
    expect(screen.queryByLabelText(/^Base URL/)).toBeNull()
    expect(screen.queryByLabelText(/^Key env var/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Test connection' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls[0].init?.method).toBe('PATCH')
    expect(Object.keys(sent(calls[0])).sort()).toEqual(['enabled', 'label', 'models', 'priority'])
  })

  it('shows the server error and keeps the dialog open', async () => {
    stub(() => ({ ok: false, body: { error: 'slug must be 2-32 lowercase letters' } }))
    const onSaved = vi.fn()
    render(<ProviderDialog kind="courier" provider={null} onClose={() => {}} onSaved={onSaved} />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('slug must be 2-32 lowercase letters')).toBeTruthy()
    expect(onSaved).not.toHaveBeenCalled()
    expect(sent(calls[0])).toMatchObject({ kind: 'courier', adapter: 'generic_http' })
  })

  it('refuses settings that are not JSON before sending', async () => {
    stub(() => ({ ok: true, body: {} }))
    render(<ProviderDialog kind="courier" provider={null} onClose={() => {}} onSaved={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^Settings \(JSON\)/), { target: { value: '{nope' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Settings are not valid JSON.')).toBeTruthy()
    expect(calls).toHaveLength(0)
  })
})

describe('ModelsEditor', () => {
  it('turns capabilities on and off and drops costs of units it no longer serves', () => {
    const onChange = vi.fn()
    const m = { modelId: 'x', label: '', capabilities: ['text' as const], defaultFor: [], enabled: true, config: '', costs: { token_1k_in: '1', image: '2' } }
    render(<ModelsEditor models={[m]} custom onChange={onChange} />)
    expect(screen.queryByRole('button', { name: 'Video' })).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: 'Images' })[0])
    expect(onChange.mock.calls[0][0][0].capabilities).toEqual(['text', 'image'])
    expect(modelsBody([m]).models![0]).toMatchObject({ costs: { token_1k_in: '1' }, label: 'x' })
    expect(modelsBody([{ ...m, config: '{bad' }]).error).toBe('x')
  })
})

describe('registry parts', () => {
  it('HealthBadge and KeysList show state from names only', () => {
    render(<><HealthBadge provider={row() as any} /><KeysList provider={row({ secrets: [{ field: 'api_key', env: 'PROVIDER_X_API_KEY', set: null }] }) as any} /></>)
    expect(screen.getByText('Key missing')).toBeTruthy()
    expect(screen.getByText('not checked here')).toBeTruthy()
  })
})
