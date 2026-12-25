import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ aiChat: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: (...a: unknown[]) => h.aiChat(...a) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ errText: (e: any) => String(e?.message || 'error') }))

import { aiExtract, aiGenerate } from '@controller/lib/outreach/workflows/nodes/ai'
import { askStructured, parseSchemaText, validateSchema } from '@controller/lib/outreach/workflows/nodes/ai-util'
import { extractFields } from '@controller/lib/outreach/workflows/nodes/structured'
import { withNodeSignal } from '@controller/lib/outreach/workflows/nodes/types'

const schema = {
  type: 'object',
  required: ['city', 'qty'],
  properties: { city: { type: 'string', enum: ['Pune', 'Delhi'] }, qty: { type: 'integer', minimum: 1 }, tags: { type: 'array', items: { type: 'string' } } },
  additionalProperties: false,
}
const ctx = (config: Record<string, unknown>) => ({ config }) as any

beforeEach(() => vi.clearAllMocks())

describe('validateSchema', () => {
  it('accepts a matching value', () => expect(validateSchema({ city: 'Pune', qty: 2, tags: ['a'] }, schema)).toEqual([]))

  it('names each problem with its path', () => {
    const errors = validateSchema({ city: 'Goa', qty: 0, tags: ['a', 3], extra: 1 }, schema)
    expect(errors).toEqual(expect.arrayContaining(['$.city: must be one of ["Pune","Delhi"]', '$.qty: must be at least 1', '$.tags[1]: expected string, got number', '$: unexpected "extra"']))
  })

  it('reports a missing required key and a wrong top-level type', () => {
    expect(validateSchema({ city: 'Pune' }, schema)).toEqual(['$: missing required "qty"'])
    expect(validateSchema([], schema)).toEqual(['$: expected object, got array'])
  })

  it('treats integer and number apart, and accepts a list of types', () => {
    expect(validateSchema(1.5, { type: 'integer' })).toHaveLength(1)
    expect(validateSchema(1, { type: 'number' })).toEqual([])
    expect(validateSchema(null, { type: ['string', 'null'] })).toEqual([])
  })
})

describe('parseSchemaText', () => {
  it('is null for none, an object for JSON text, an error otherwise', () => {
    expect(parseSchemaText('  ')).toBeNull()
    expect(parseSchemaText('{"type":"object"}')).toEqual({ schema: { type: 'object' } })
    expect(parseSchemaText('{nope')).toEqual({ error: 'bad_schema' })
    expect(parseSchemaText('[1]')).toEqual({ error: 'bad_schema' })
  })
})

describe('askStructured', () => {
  it('returns a valid first answer with one call', async () => {
    h.aiChat.mockResolvedValueOnce({ content: '```json\n{"city":"Pune","qty":2}\n```' })
    expect(await askStructured({ system: 's', user: 'u', maxTokens: 100, schema })).toEqual({ ok: true, value: { city: 'Pune', qty: 2 } })
    expect(h.aiChat).toHaveBeenCalledTimes(1)
    expect(h.aiChat.mock.calls[0][0]).toMatchObject({ feature: 'outreach_workflow', cacheNamespace: 'platform', jsonMode: true })
  })

  it('repairs once with the validation errors in the prompt', async () => {
    h.aiChat.mockResolvedValueOnce({ content: '{"city":"Goa","qty":2}' }).mockResolvedValueOnce({ content: '{"city":"Delhi","qty":2}' })
    expect(await askStructured({ system: 's', user: 'u', maxTokens: 100, schema })).toEqual({ ok: true, value: { city: 'Delhi', qty: 2 } })
    expect(h.aiChat).toHaveBeenCalledTimes(2)
    expect(h.aiChat.mock.calls[1][0].messages[1].content).toContain('$.city: must be one of')
  })

  it('gives the errors after the second miss, never a third call', async () => {
    h.aiChat.mockResolvedValue({ content: 'not json at all' })
    expect(await askStructured({ system: 's', user: 'u', maxTokens: 100, schema })).toEqual({ ok: false, errors: ['answer is not valid JSON'] })
    expect(h.aiChat).toHaveBeenCalledTimes(2)
  })
})

describe('extractFields', () => {
  it('reads each conversation itself: a near match in the cache is another one', async () => {
    h.aiChat.mockResolvedValue({ content: '{"stop":true}' })
    const stop = [{ name: 'stop', type: 'boolean' as const, description: '', values: [] }]
    expect(await extractFields(stop, '', "Caller: Don't call me again.")).toEqual({ stop: true })
    expect(h.aiChat.mock.calls[0][0]).toMatchObject({ noCache: true })
  })
})

describe('ai.extract and ai.generate with a schema', () => {
  it('extract: ok exit with the data, and the top-level keys as vars', async () => {
    h.aiChat.mockResolvedValueOnce({ content: '{"city":"Pune","qty":3}' })
    const r = await aiExtract.execute(ctx({ text: '3 to Pune', fields: [], schema: JSON.stringify(schema) }))
    expect(r).toMatchObject({ kind: 'next', port: 'ok', vars: { city: 'Pune', qty: 3 }, output: { ok: true, data: { city: 'Pune', qty: 3 } } })
  })

  it('extract: the invalid exit when the repair also misses', async () => {
    h.aiChat.mockResolvedValue({ content: '{"city":"Goa"}' })
    const r = await aiExtract.execute(ctx({ text: '3 to Goa', fields: [], schema: JSON.stringify(schema) }))
    expect(r).toMatchObject({ kind: 'next', port: 'invalid', output: { ok: false, error: 'invalid_output' } })
    expect(h.aiChat).toHaveBeenCalledTimes(2)
  })

  it('extract: a schema that is not JSON takes the error exit without calling the model', async () => {
    const r = await aiExtract.execute(ctx({ text: 'x', fields: ['a'], schema: '{oops' }))
    expect(r).toMatchObject({ port: 'error', output: { error: 'bad_schema' } })
    expect(h.aiChat).not.toHaveBeenCalled()
  })

  it('generate: structured data as {{nodes.<id>.data}}', async () => {
    h.aiChat.mockResolvedValueOnce({ content: '["a","b"]' })
    const r = await aiGenerate.execute(ctx({ prompt: 'two tags', schema: '{"type":"array","items":{"type":"string"}}' }))
    expect(r).toMatchObject({ port: 'ok', output: { data: ['a', 'b'] } })
  })
})

describe('tokens and cost', () => {
  it('adds usage to the step output and sums it into vars._aiUsage', async () => {
    h.aiChat.mockResolvedValueOnce({ content: 'Late delivery.', usage: { promptTokens: 120, completionTokens: 8, costInr: 0.02 } })
    const c = { config: { text: 'A long message' }, signal: new AbortController().signal, run: { context: { vars: { _aiUsage: { inputTokens: 10, outputTokens: 2, cost: 0.01 } } } } } as any
    const { aiSummarize } = await import('@controller/lib/outreach/workflows/nodes/ai')
    const r = await withNodeSignal(c.signal, () => aiSummarize.execute(c))
    expect(r).toMatchObject({ port: 'ok', output: { usage: { inputTokens: 120, outputTokens: 8, cost: 0.02 } }, vars: { _aiUsage: { inputTokens: 130, outputTokens: 10, cost: 0.03 } } })
  })

  it('leaves the output alone when the gateway reports no usage', async () => {
    h.aiChat.mockResolvedValueOnce({ content: 'Late delivery.' })
    const { aiSummarize } = await import('@controller/lib/outreach/workflows/nodes/ai')
    const c = { config: { text: 'A long message' }, signal: new AbortController().signal } as any
    const r: any = await withNodeSignal(c.signal, () => aiSummarize.execute(c))
    expect(r.output.usage).toBeUndefined()
    expect(r.vars).toBeUndefined()
  })
})
