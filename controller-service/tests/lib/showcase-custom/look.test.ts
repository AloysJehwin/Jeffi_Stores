// @vitest-environment node
import { createHmac } from 'node:crypto'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The custom design's look check: the camera's tokens, the pictures asked for, and one look, at most three repairs and
// one more look, with a repair that left its section worse taken back.

const m = vi.hoisted(() => ({ aiVision: vi.fn(), move: vi.fn(), holdBudget: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({ aiVision: m.aiVision }))
vi.mock('@/lib/shared/s3', () => ({ publicMediaHosts: async () => ['cdn.example.com'] }))
vi.mock('@/lib/tenant-registry/shared', () => ({ ROOT_DOMAIN: 'example.com' }))
vi.mock('@controller/lib/showcase-custom/store', () => ({ move: m.move }))
vi.mock('@controller/lib/showcase-custom/money', () => ({ holdBudget: m.holdBudget }))

import { cameraToken, lookAt, previewToken, previewTokenOk, takePictures, type Repair } from '@controller/lib/showcase-custom/look'
import type { CustomDesign } from '@controller/lib/showcase-custom/types'
import { tokenOk } from '../../../look-camera/server.mjs'

const SITE_ID = '11111111-1111-4111-8111-111111111111'
const SECRET = 'platform-secret'
const block = (id: string, label: string, extra: object = {}) => ({ id, type: 'code_section', v: 1, props: { label, ...extra } })
const PAGE = { schemaVersion: 1, blocks: { h: block('h', 'Header'), a: block('a', 'Opening'), b: block('b', 'Our story') }, order: ['h', 'a', 'b'] } as any
const SITE = { id: SITE_ID, theme: null } as any
const DESIGN = { id: 'd1', siteId: SITE_ID, page: PAGE, theme: null, workerId: 'w1' } as unknown as CustomDesign
const measure = (id: string, extra: object = {}) => ({ id, top: 0, height: 400, wide: 0, tiny: 0, small: 0, broken: 0, soft: 0, ...extra })
const shots = (a: object = {}) => [{ width: 390, screen: 844, height: 1200, images: ['p1', 'p2'], measures: { overflow: 0, sections: [measure('h'), measure('a', a), measure('b')] } }]
const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status })
const said = (...findings: object[]) => ({ ok: true, text: JSON.stringify({ findings }) })
const fixed: Repair = async b => ({ ...b, props: { ...b.props, fixed: true } })

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(process.env, { SHOWCASE_LOOK_BROWSER: 'true', LOOK_CAMERA_URL: 'http://camera.test:8790/', SERVICE_AUTH_SECRET: SECRET, NEXT_PUBLIC_ECOM_URL: 'https://ecom.example.com' })
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  m.holdBudget.mockReturnValue(() => {})
  m.move.mockResolvedValue({ id: 'd1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  for (const k of ['SHOWCASE_LOOK_BROWSER', 'LOOK_CAMERA_URL', 'SERVICE_AUTH_SECRET', 'NEXT_PUBLIC_ECOM_URL']) delete process.env[k]
})

describe('the tokens', () => {
  it('open the one site for three minutes', () => {
    const now = Date.now()
    const t = previewToken(SITE_ID, now)!
    expect(previewTokenOk(t, SITE_ID, now)).toBe(true)
    expect(previewTokenOk(t, '22222222-2222-4222-8222-222222222222', now)).toBe(false)
    expect(previewTokenOk(t, SITE_ID, now + 181_000)).toBe(false)
    expect(previewTokenOk(`${t}x`, SITE_ID, now)).toBe(false)
    expect(previewTokenOk(undefined, SITE_ID, now)).toBe(false)
  })

  it('are what the camera asks for, under the key derived for it', () => {
    const key = createHmac('sha256', SECRET).update('jeffi-look-camera-v1').digest()
    expect(tokenOk(`Bearer ${cameraToken()}`, key)).toBe(true)
    expect(tokenOk(`Bearer ${previewToken(SITE_ID)}`, key)).toBe(false)
  })

  it('are not made without the platform key', () => {
    delete process.env.SERVICE_AUTH_SECRET
    expect(previewToken(SITE_ID)).toBeNull()
    expect(cameraToken()).toBeNull()
    expect(previewTokenOk('a.b', SITE_ID)).toBe(false)
  })
})

describe('the pictures', () => {
  it('are asked of the camera for the signed look page, with our picture store allowed', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    fetchMock.mockResolvedValue(answer({ ok: true, shots: shots(), blocked: ['fonts.googleapis.com', 4], ms: 4300, memoryPeakMb: 690 }))
    await expect(takePictures(SITE_ID)).resolves.toEqual({ shots: shots(), blocked: ['fonts.googleapis.com'] })
    // Its pod's memory peak goes to the log.
    expect(info).toHaveBeenCalledWith(expect.stringContaining('memory peak so far 690 MB'))
    info.mockRestore()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://camera.test:8790/shoot')
    expect(init.headers.authorization).toMatch(/^Bearer [\w-]+\.[\w-]+$/)
    const body = JSON.parse(init.body)
    expect(body.allow).toEqual(['cdn.example.com'])
    const asked = new URL(body.url)
    expect(`${asked.origin}${asked.pathname}`).toBe(`https://ecom.example.com/look/${SITE_ID}`)
    expect(previewTokenOk(asked.searchParams.get('t') ?? undefined, SITE_ID)).toBe(true)
  })

  it('are none while the switch is off, the camera is busy or does not answer', async () => {
    process.env.SHOWCASE_LOOK_BROWSER = 'false'
    await expect(takePictures(SITE_ID)).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    process.env.SHOWCASE_LOOK_BROWSER = 'true'
    fetchMock.mockResolvedValueOnce(answer({ error: 'busy' }, 429))
    await expect(takePictures(SITE_ID)).resolves.toBeNull()
    fetchMock.mockRejectedValueOnce(new Error('connect ECONNREFUSED'))
    await expect(takePictures(SITE_ID)).resolves.toBeNull()
  })
})

describe('the look', () => {
  it('from the code alone repairs nothing when the code shows nothing', async () => {
    process.env.SHOWCASE_LOOK_BROWSER = 'false'
    const repair = vi.fn()
    const r = await lookAt(DESIGN, SITE, repair)
    expect(r.page).toBeNull()
    expect(r.look).toMatchObject({ checked: 'code', findings: [], repaired: [] })
    expect(repair).not.toHaveBeenCalled()
    expect(m.aiVision).not.toHaveBeenCalled()
  })

  it('in pictures repairs what was measured and seen, saves it for the camera and looks once more', async () => {
    fetchMock.mockResolvedValueOnce(answer({ ok: true, shots: shots({ wide: 2 }), blocked: [] })).mockResolvedValueOnce(answer({ ok: true, shots: shots(), blocked: [] }))
    m.aiVision.mockResolvedValueOnce(said({ section: 'b', problem: 'The text sits on the busy part of the photo.', severity: 'high' }, { section: 'zz', problem: 'x', severity: 'high' })).mockResolvedValueOnce(said())
    const repair = vi.fn(fixed)
    const r = await lookAt(DESIGN, SITE, repair)
    expect(repair.mock.calls.map(c => [c[0].id, c[1].map((f: { severity: string }) => f.severity)])).toEqual([
      ['a', ['high']],
      ['b', ['high']],
    ])
    expect(m.move).toHaveBeenCalledWith('d1', { from: ['checking'], by: 'w1', set: { page: expect.objectContaining({ blocks: expect.objectContaining({ a: expect.objectContaining({ props: { label: 'Opening', fixed: true } }) }) }) } })
    expect(m.aiVision).toHaveBeenCalledTimes(2)
    expect(m.aiVision.mock.calls[0][0]).toEqual(['p1', 'p2'])
    expect(m.aiVision.mock.calls[0][3]).toEqual({ feature: 'showcase_custom_look', provider: 'anthropic' })
    expect(r.page?.blocks.b.props).toEqual({ label: 'Our story', fixed: true })
    expect(r.look).toMatchObject({ checked: 'pictures', findings: [], repaired: ['Opening', 'Our story'] })
  })

  it('takes back a repair that left its section looking worse', async () => {
    fetchMock.mockResolvedValueOnce(answer({ ok: true, shots: shots({ wide: 2 }), blocked: [] })).mockResolvedValueOnce(answer({ ok: true, shots: shots(), blocked: [] }))
    m.aiVision
      .mockResolvedValueOnce(said({ section: 'b', problem: 'Crowded.', severity: 'high' }))
      .mockResolvedValueOnce(said({ section: 'b', problem: 'Text cut off.', severity: 'high' }, { section: 'b', problem: 'Picture stretched.', severity: 'high' }))
    const r = await lookAt(DESIGN, SITE, vi.fn(fixed))
    expect(r.page?.blocks.a.props).toEqual({ label: 'Opening', fixed: true })
    expect(r.page?.blocks.b).toBe(PAGE.blocks.b)
    expect(r.look.repaired).toEqual(['Opening'])
    expect(r.look.findings).toEqual([{ section: 'Our story', problem: 'Crowded.', severity: 'high' }])
  })

  it('leaves out pictures of another page, as when the camera was shown a page that is not there', async () => {
    fetchMock.mockImplementation(async () => answer({ ok: true, shots: [{ ...shots()[0], measures: { overflow: 0, sections: [] } }], blocked: [] }))
    const repair = vi.fn()
    const r = await lookAt(DESIGN, SITE, repair)
    expect(m.aiVision).not.toHaveBeenCalled()
    expect(repair).not.toHaveBeenCalled()
    expect(r).toMatchObject({ page: null, look: { checked: 'code', findings: [] } })
  })

  it('without the money for the AI still repairs what the browser measured', async () => {
    m.holdBudget.mockReturnValue(null)
    fetchMock.mockImplementation(async () => answer({ ok: true, shots: shots({ wide: 1 }), blocked: [] }))
    const r = await lookAt(DESIGN, SITE, vi.fn(fixed))
    expect(m.aiVision).not.toHaveBeenCalled()
    expect(r.look.checked).toBe('code')
    expect(r.look.repaired).toEqual(['Opening'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
