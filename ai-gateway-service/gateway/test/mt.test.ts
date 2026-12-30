// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { parseTranslateRequest, runTranslate, TranslateError } from '../src/providers/mt'

const req = { source: 'en', target: 'ta', segments: ['Hammer', 'Saw'] }
const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

afterEach(() => vi.unstubAllGlobals())

describe('parseTranslateRequest', () => {
  it('passes a good request and drops an empty keep list', () => {
    expect(parseTranslateRequest({ ...req, keep: [], extra: 1 })).toEqual(req)
    expect(parseTranslateRequest({ ...req, keep: ['Jeffi'] })).toEqual({ ...req, keep: ['Jeffi'] })
  })

  it.each([
    [{ ...req, source: 'English' }],
    [{ ...req, target: undefined }],
    [{ ...req, segments: [] }],
    [{ ...req, segments: ['a', 2] }],
    [{ ...req, segments: Array(65).fill('a') }],
    [{ ...req, segments: ['a'.repeat(40_001)] }],
    [{ ...req, keep: ['a'.repeat(201)] }],
  ])('rejects %j', body => {
    expect(() => parseTranslateRequest(body)).toThrow(TranslateError)
  })
})

describe('runTranslate', () => {
  it('returns one translation per segment, with no usage or price', async () => {
    answer(200, { translations: ['சுத்தியல்', 'ரம்பம்'], model: 'indictrans2-dist-200M', costInr: 5 })
    expect(await runTranslate(req)).toEqual({ translations: ['சுத்தியல்', 'ரம்பம்'], model: 'indictrans2-dist-200M' })
  })

  it('keeps a 400 from the model server and turns everything else into a 503', async () => {
    answer(400, { detail: 'no model for en -> xx' })
    await expect(runTranslate(req)).rejects.toMatchObject({ status: 400, message: 'no model for en -> xx' })
    answer(200, { translations: ['one'] })
    await expect(runTranslate(req)).rejects.toMatchObject({ status: 503 })
    answer(500, { detail: 'translation failed' })
    await expect(runTranslate(req)).rejects.toMatchObject({ status: 503 })
    vi.stubGlobal('fetch', vi.fn(async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }) }))
    await expect(runTranslate(req)).rejects.toMatchObject({ status: 503, message: 'translation unreachable: ECONNREFUSED' })
  })
})
