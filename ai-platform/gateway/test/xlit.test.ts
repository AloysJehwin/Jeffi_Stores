// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { parseTransliterateRequest, runTransliterate } from '../src/providers/xlit'
import { TranslateError } from '../src/providers/mt'

const req = { lang: 'ta', segments: ['vanakkam', 'nandri'] }
const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

afterEach(() => vi.unstubAllGlobals())

describe('parseTransliterateRequest', () => {
  it('passes a good request and drops extra fields', () => {
    expect(parseTransliterateRequest({ ...req, extra: 1 })).toEqual(req)
  })

  it.each([
    [{ ...req, lang: 'Tamil' }],
    [{ ...req, lang: undefined }],
    [{ ...req, segments: [] }],
    [{ ...req, segments: ['a', 2] }],
    [{ ...req, segments: Array(65).fill('a') }],
    [{ ...req, segments: ['a'.repeat(40_001)] }],
  ])('rejects %j', body => {
    expect(() => parseTransliterateRequest(body)).toThrow(TranslateError)
  })
})

describe('runTransliterate', () => {
  it('returns one transliteration per segment', async () => {
    answer(200, { transliterations: ['வணக்கம்', 'நன்றி'], model: 'indicxlit-v1' })
    expect(await runTransliterate(req)).toEqual({ transliterations: ['வணக்கம்', 'நன்றி'], model: 'indicxlit-v1' })
  })

  it('keeps a 400 and turns a missing model or a short answer into a 503', async () => {
    answer(400, { detail: 'no transliteration for xx' })
    await expect(runTransliterate(req)).rejects.toMatchObject({ status: 400, message: 'no transliteration for xx' })
    answer(501, { detail: 'transliteration is not installed' })
    await expect(runTransliterate(req)).rejects.toMatchObject({ status: 503 })
    answer(200, { transliterations: ['one'] })
    await expect(runTransliterate(req)).rejects.toMatchObject({ status: 503 })
  })
})
