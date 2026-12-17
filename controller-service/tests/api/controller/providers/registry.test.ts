import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ session: { userId: 'u1', email: 'a@x.test', role: 'admin' } as any, scopes: [] as (string | null)[] }))
vi.mock('@/lib/controller-auth/gate', () => ({
  CONTROLLER_SID: 'controller_sid',
  requireController: vi.fn(async (_req: unknown, scope: string | null) => {
    h.scopes.push(scope)
    return h.session ?? NextResponse.json({ error: 'Sign in' }, { status: 401 })
  }),
}))
const repo = vi.hoisted(() => ({
  listProviders: vi.fn(), getProvider: vi.fn(), createProvider: vi.fn(), updateProvider: vi.fn(), deleteProvider: vi.fn(), recordHealth: vi.fn(), reorder: vi.fn(),
}))
vi.mock('@controller/lib/provider-registry/repo', () => repo)
const gw = vi.hoisted(() => ({ gatewayRegistry: vi.fn(), reloadGateway: vi.fn(), testOnGateway: vi.fn() }))
vi.mock('@controller/lib/provider-registry/gateway', () => gw)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn() }))
vi.mock('@/lib/controller-auth/audit', () => audit)
vi.mock('@/lib/integrations/central', () => ({ centralDelhivery: vi.fn(async () => null), centralShiprocket: vi.fn(async () => null) }))
vi.mock('@/lib/shipping/delhivery', () => ({ verifyDelhiveryToken: vi.fn() }))
vi.mock('@/lib/shipping/providers', () => ({ getProvider: vi.fn() }))
const courier = vi.hoisted(() => ({ callOperation: vi.fn() }))
vi.mock('@/lib/shipping/providers/generic/courier', () => courier)

import * as list from '@controller/app/api/(controller)/controller/providers/registry/route'
import * as one from '@controller/app/api/(controller)/controller/providers/registry/[id]/route'
import * as testOne from '@controller/app/api/(controller)/controller/providers/registry/[id]/test/route'
import * as testDraft from '@controller/app/api/(controller)/controller/providers/registry/test/route'
import * as order from '@controller/app/api/(controller)/controller/providers/registry/reorder/route'

const ID = '11111111-2222-4333-8444-555555555555'
const ID2 = '11111111-2222-4333-8444-666666666666'
const url = 'http://controller.localhost/api/controller/providers/registry'
const req = (method: string, body?: unknown, path = '') =>
  new NextRequest(`${url}${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: ID }) }

const view = (o: Record<string, unknown> = {}) => ({
  id: ID, kind: 'ai', slug: 'openrouter', label: 'OpenRouter', adapter: 'openai_compatible', baseUrl: 'https://openrouter.ai/api/v1', config: {},
  credentials: { api_key: 'PROVIDER_OPENROUTER_API_KEY' }, enabled: true, priority: 50, builtin: false,
  health: { status: null, detail: null, checkedAt: null }, models: [], secrets: [], updatedBy: null, updatedAt: '2026-12-17T00:00:00.000Z', ...o,
})
const draft = (o: Record<string, unknown> = {}) => ({
  kind: 'ai', slug: 'openrouter', label: 'OpenRouter', adapter: 'openai_compatible', baseUrl: 'https://openrouter.ai/api/v1/',
  credentials: { api_key: 'PROVIDER_OPENROUTER_API_KEY' }, priority: 50,
  models: [{ modelId: 'meta/llama-4', label: 'Llama 4', capabilities: ['text'], defaultFor: ['text'], costs: { token_1k_in: '0.02', token_1k_out: 0.08 } }],
  ...o,
})

beforeEach(() => {
  vi.clearAllMocks()
  h.scopes = []
  h.session = { userId: 'u1', email: 'a@x.test', role: 'admin' }
  repo.listProviders.mockResolvedValue([view(), view({ id: ID2, slug: 'anthropic', label: 'Claude', adapter: 'builtin', builtin: true, credentials: {}, baseUrl: null })])
  repo.getProvider.mockResolvedValue(view())
  repo.createProvider.mockResolvedValue(ID)
  gw.gatewayRegistry.mockResolvedValue({
    loadedAt: '2026-12-17T00:00:00.000Z',
    providers: [
      { slug: 'openrouter', label: 'OpenRouter', adapter: 'openai_compatible', builtin: false, enabled: true, priority: 50, capabilities: ['text'], configured: false, missing: ['PROVIDER_OPENROUTER_API_KEY'] },
      { slug: 'anthropic', label: 'Claude', adapter: 'builtin', builtin: true, enabled: true, priority: 10, capabilities: ['text', 'vision'], configured: true, missing: [] },
    ],
  })
  gw.testOnGateway.mockResolvedValue({ ok: true, message: 'OpenRouter answered and listed 3 models', latencyMs: 120 })
})

describe('provider registry API', () => {
  it('reads with providers:read and writes with providers:write', async () => {
    await list.GET(req('GET'))
    await list.POST(req('POST', draft()))
    await one.PATCH(req('PATCH', { enabled: false }), ctx)
    await one.DELETE(req('DELETE'), ctx)
    await testOne.POST(req('POST'), ctx)
    await testDraft.POST(req('POST', draft()))
    await order.POST(req('POST', { kind: 'ai', ids: [ID] }))
    expect(h.scopes).toEqual(['providers:read', ...Array(6).fill('providers:write')])
  })

  it('refuses a caller without a session before touching the registry', async () => {
    h.session = null
    expect((await list.GET(req('GET'))).status).toBe(401)
    expect((await list.POST(req('POST', draft()))).status).toBe(401)
    expect(repo.listProviders).not.toHaveBeenCalled()
    expect(repo.createProvider).not.toHaveBeenCalled()
  })

  it('GET joins the gateway view: env names set or missing, never a value', async () => {
    const data = await (await list.GET(req('GET', undefined, '?kind=ai'))).json()
    expect(repo.listProviders).toHaveBeenCalledWith('ai')
    expect(data.gateway).toEqual({ reachable: true, loadedAt: '2026-12-17T00:00:00.000Z' })
    expect(data.providers[0].secrets).toEqual([{ field: 'api_key', env: 'PROVIDER_OPENROUTER_API_KEY', set: false }])
    expect(data.providers[0].live).toMatchObject({ configured: false, missing: ['PROVIDER_OPENROUTER_API_KEY'] })
    expect(data.providers[1].secrets).toEqual([])
    expect(data.providers[1].live).toMatchObject({ configured: true })
  })

  it('GET still lists rows when the gateway is down, with key state unknown', async () => {
    gw.gatewayRegistry.mockResolvedValue(null)
    const data = await (await list.GET(req('GET'))).json()
    expect(data.gateway.reachable).toBe(false)
    expect(data.providers[0].secrets[0].set).toBeNull()
    expect(data.providers[0].live).toBeNull()
  })

  it('GET skips the gateway for other kinds and rejects an unknown kind', async () => {
    await list.GET(req('GET', undefined, '?kind=courier'))
    expect(gw.gatewayRegistry).not.toHaveBeenCalled()
    expect((await list.GET(req('GET', undefined, '?kind=fax'))).status).toBe(400)
  })

  it('POST saves a checked row, audits it and reloads the gateway', async () => {
    const res = await list.POST(req('POST', draft()))
    expect(res.status).toBe(201)
    const [w, by] = repo.createProvider.mock.calls[0]
    expect(by).toBe('a@x.test')
    expect(w).toMatchObject({ kind: 'ai', slug: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', enabled: true, priority: 50 })
    expect(w.models[0]).toMatchObject({ modelId: 'meta/llama-4', capabilities: ['text'], defaultFor: ['text'], costs: { token_1k_in: 0.02, token_1k_out: 0.08 } })
    expect(audit.controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'create', entityType: 'provider_registry', entityId: ID }))
    expect(gw.reloadGateway).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a coded name', { slug: 'anthropic' }, /coded in the platform/],
    ['a bad slug', { slug: 'Open Router' }, /slug must be/],
    ['a key value instead of an env name', { credentials: { api_key: 'sk-live-123' } }, /PROVIDER_ACME_API_KEY/],
    ['another secret env name', { credentials: { api_key: 'AI_GATEWAY_TOKEN' } }, /PROVIDER_ACME_API_KEY/],
    ['a metadata host', { baseUrl: 'http://169.254.169.254/latest' }, /metadata or link-local/],
    ['a URL with a password', { baseUrl: 'https://u:p@x.test' }, /user or password/],
    ['an auth header in config', { config: { headers: { Authorization: 'Bearer x' } } }, /carries a key/],
    ['an unknown adapter', { adapter: 'soap' }, /adapter must be one of/],
    ['a video model on a custom provider', { models: [{ modelId: 'v1', capabilities: ['video'] }] }, /cannot serve video/],
    ['a cost in a unit the model does not serve', { models: [{ modelId: 'm', capabilities: ['text'], costs: { image: 1 } }] }, /not a unit/],
    ['a negative cost', { models: [{ modelId: 'm', capabilities: ['text'], costs: { token_1k_in: -1 } }] }, /non-negative/],
    ['a WhatsApp provider', { kind: 'whatsapp', adapter: 'generic_http' }, /no custom whatsapp provider/],
  ])('POST rejects %s', async (_name, patch, msg) => {
    const res = await list.POST(req('POST', draft(patch)))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(msg)
    expect(repo.createProvider).not.toHaveBeenCalled()
  })

  it('PATCH switches a coded provider and refuses its endpoint fields', async () => {
    repo.getProvider.mockResolvedValue(view({ slug: 'anthropic', adapter: 'builtin', builtin: true, credentials: {}, baseUrl: null }))
    const ok = await one.PATCH(req('PATCH', { enabled: false, priority: 5 }), ctx)
    expect(ok.status).toBe(200)
    expect(repo.updateProvider.mock.calls[0][1]).toEqual({ enabled: false, priority: 5 })
    expect(audit.controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'update', summary: expect.stringContaining('Updated') }))
    const no = await one.PATCH(req('PATCH', { baseUrl: 'https://x.test' }), ctx)
    expect(no.status).toBe(400)
    expect((await one.PATCH(req('PATCH', {}), ctx)).status).toBe(400)
  })

  it('PATCH lets a coded provider gain models that may serve video', async () => {
    repo.getProvider.mockResolvedValue(view({ slug: 'google', adapter: 'builtin', builtin: true, credentials: {}, baseUrl: null }))
    await one.PATCH(req('PATCH', { models: [{ modelId: 'veo-4', capabilities: ['video'], costs: { video_second: 30 } }] }), ctx)
    expect(repo.updateProvider.mock.calls[0][1].models[0]).toMatchObject({ modelId: 'veo-4', costs: { video_second: 30 } })
  })

  it('DELETE removes a custom provider; a coded one is refused by the repo', async () => {
    expect((await one.DELETE(req('DELETE'), ctx)).status).toBe(200)
    expect(repo.deleteProvider).toHaveBeenCalled()
    const { TeamError } = await import('@controller/lib/team-access/errors')
    repo.deleteProvider.mockRejectedValueOnce(new TeamError(400, 'A provider coded in the platform can be switched off, not removed'))
    expect((await one.DELETE(req('DELETE'), ctx)).status).toBe(400)
  })

  it('an unknown id is a 404', async () => {
    const { TeamError } = await import('@controller/lib/team-access/errors')
    repo.getProvider.mockRejectedValue(new TeamError(404, 'No such provider'))
    expect((await one.PATCH(req('PATCH', { enabled: true }), ctx)).status).toBe(404)
  })

  it('tests a saved AI provider on the gateway with its draft and keeps the health', async () => {
    const out = await (await testOne.POST(req('POST'), ctx)).json()
    expect(out.ok).toBe(true)
    const target = gw.testOnGateway.mock.calls[0][0]
    expect(target.provider).toMatchObject({ slug: 'openrouter', base_url: 'https://openrouter.ai/api/v1', credentials: { api_key: 'PROVIDER_OPENROUTER_API_KEY' } })
    expect(repo.recordHealth).toHaveBeenCalledWith(ID, true, 'OpenRouter answered and listed 3 models')
    expect(gw.reloadGateway).not.toHaveBeenCalled()
  })

  it('tests a coded AI provider by slug', async () => {
    repo.getProvider.mockResolvedValue(view({ slug: 'anthropic', adapter: 'builtin', builtin: true }))
    await testOne.POST(req('POST'), ctx)
    expect(gw.testOnGateway).toHaveBeenCalledWith({ slug: 'anthropic' })
  })

  it('a coded courier with no central account fails its test without throwing', async () => {
    repo.getProvider.mockResolvedValue(view({ kind: 'courier', slug: 'delhivery', adapter: 'builtin', builtin: true }))
    const out = await (await testOne.POST(req('POST'), ctx)).json()
    expect(out.ok).toBe(false)
    expect(out.message).toMatch(/No central Delhivery account/)
    expect(repo.recordHealth).toHaveBeenCalledWith(ID, false, expect.any(String))
  })

  it('tests an unsaved AI draft and nothing else', async () => {
    const out = await (await testDraft.POST(req('POST', draft()))).json()
    expect(out.ok).toBe(true)
    expect(gw.testOnGateway.mock.calls[0][0].provider.models[0]).toMatchObject({ model_id: 'meta/llama-4', default_for: ['text'] })
    expect(repo.createProvider).not.toHaveBeenCalled()
    const courier = await testDraft.POST(req('POST', draft({ kind: 'courier', adapter: 'generic_http', models: undefined })))
    expect(courier.status).toBe(400)
  })

  it('checks a generic courier settings on create and names the bad field', async () => {
    const config = { operations: { create: { method: 'POST', path: '/orders', map: { awb: 'data.awb' } } } }
    const base = { kind: 'courier', slug: 'swift', label: 'Swift', adapter: 'generic_http', baseUrl: 'https://api.swift.test', credentials: { api_key: 'PROVIDER_SWIFT_API_KEY', webhook_token: 'PROVIDER_SWIFT_WEBHOOK_TOKEN' } }
    expect((await list.POST(req('POST', { ...base, config }))).status).toBe(201)
    expect(repo.createProvider.mock.calls[0][0]).toMatchObject({ kind: 'courier', credentials: { webhook_token: 'PROVIDER_SWIFT_WEBHOOK_TOKEN' } })
    const bad = await list.POST(req('POST', { ...base, config: { operations: { create: { path: '/orders' } } } }))
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toMatch(/map.awb is required/)
    expect(gw.reloadGateway).not.toHaveBeenCalled()
  })

  it('tests a saved generic courier with the controller env key', async () => {
    const config = { operations: { create: { method: 'POST', path: '/o', map: { awb: 'awb' } }, test: { method: 'GET', path: '/me' } } }
    repo.getProvider.mockResolvedValue(view({ kind: 'courier', slug: 'swift', label: 'Swift', adapter: 'generic_http', config, credentials: { api_key: 'PROVIDER_SWIFT_API_KEY' } }))
    delete process.env.PROVIDER_SWIFT_API_KEY
    let out = await (await testOne.POST(req('POST'), ctx)).json()
    expect(out).toMatchObject({ ok: false })
    expect(out.message).toMatch(/PROVIDER_SWIFT_API_KEY is not set on the controller/)
    process.env.PROVIDER_SWIFT_API_KEY = 'k'
    courier.callOperation.mockResolvedValueOnce({})
    out = await (await testOne.POST(req('POST'), ctx)).json()
    expect(out).toMatchObject({ ok: true, message: 'Swift answered the test call.' })
    expect(courier.callOperation.mock.calls[0][0].creds).toEqual({ api_key: 'k' })
    expect(courier.callOperation.mock.calls[0][1]).toBe('test')
    courier.callOperation.mockRejectedValueOnce(new Error('Swift: HTTP 401'))
    out = await (await testOne.POST(req('POST'), ctx)).json()
    expect(out).toMatchObject({ ok: false, message: 'Swift: HTTP 401' })
    delete process.env.PROVIDER_SWIFT_API_KEY
  })

  it('reorders one kind from a list of ids', async () => {
    expect((await order.POST(req('POST', { kind: 'ai', ids: [ID2, ID] }))).status).toBe(200)
    expect(repo.reorder).toHaveBeenCalledWith('ai', [ID2, ID], 'a@x.test')
    expect(gw.reloadGateway).toHaveBeenCalled()
    expect((await order.POST(req('POST', { kind: 'ai', ids: ['x'] }))).status).toBe(400)
    expect((await order.POST(req('POST', { kind: 'ai', ids: [ID, ID] }))).status).toBe(400)
  })
})
