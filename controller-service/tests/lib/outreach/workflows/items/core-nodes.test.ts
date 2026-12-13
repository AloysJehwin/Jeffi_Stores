import { describe, expect, it, vi } from 'vitest'
import { CORE_EXECUTORS } from '@controller/lib/outreach/workflows/items/nodes/core'
import { TOTP_EXECUTORS } from '@controller/lib/outreach/workflows/items/nodes/totp'
import { scheduleRulesToCron, TRIGGER_EXECUTORS } from '@controller/lib/outreach/workflows/items/nodes/triggers'
import { CORE_CORE_NODES } from '@controller/lib/outreach/workflows/node-manifest/core-core'
import { CORE_TRIGGER_NODES } from '@controller/lib/outreach/workflows/node-manifest/core-triggers'
import { NodeError } from '@controller/lib/outreach/workflows/items/errors'
import type { HttpRequestOptions, HttpResponse, Item, ItemsContext, ItemsResult } from '@controller/lib/outreach/workflows/items/types'
import { fakeCtx, items } from './fake-ctx'

const outputs = (r: ItemsResult): Item[][] => {
  if (r.kind !== 'output') throw new Error(`expected output, got ${r.kind}`)
  return r.outputs
}
const jsons = (list: Item[]) => list.map(x => x.json)
const run = async (type: string, ctx: ItemsContext) => outputs(await CORE_EXECUTORS[type].run(ctx))
const res = (body: unknown, status = 200, extra: Partial<HttpResponse> = {}): HttpResponse => ({ status, headers: {}, body, ...extra })
const calls = (ctx: ItemsContext): HttpRequestOptions[] => vi.mocked(ctx.helpers.httpRequest).mock.calls.map(c => c[0])

function http(config: Record<string, unknown>, inputs: Item[] = items({ a: 1 }), ...responses: HttpResponse[]) {
  const ctx = fakeCtx('core.httpRequest', { url: 'https://api.test/x', ...config }, inputs)
  const mock = vi.mocked(ctx.helpers.httpRequest)
  responses.forEach(r => mock.mockResolvedValueOnce(r))
  if (!responses.length) mock.mockResolvedValue(res({ ok: true }))
  return ctx
}

describe('manifest', () => {
  it('describes every core node as an items node with an executor', () => {
    for (const [key, spec] of Object.entries(CORE_CORE_NODES)) {
      expect(spec.items).toBe(true)
      expect(spec.n8nType).toMatch(/^n8n-nodes-base\./)
      expect(spec.category).toBe('integration')
      expect(spec.group).toBe('Core')
    }
    expect(Object.keys({ ...CORE_EXECUTORS, ...TOTP_EXECUTORS }).sort()).toEqual(Object.keys(CORE_CORE_NODES).sort())
  })
  it('keeps n8n parameter names and shapes for HTTP Request', () => {
    const f = CORE_CORE_NODES['core.httpRequest'].fields
    const key = (k: string) => f.find(x => x.key === k)!
    expect(f.map(x => x.key)).toEqual(expect.arrayContaining(['method', 'url', 'authentication', 'connectionId', 'sendQuery', 'specifyQuery', 'queryParameters', 'jsonQuery', 'sendHeaders', 'specifyHeaders', 'headerParameters', 'jsonHeaders', 'sendBody', 'contentType', 'specifyBody', 'bodyParameters', 'jsonBody', 'body', 'rawContentType', 'inputDataFieldName', 'options']))
    expect(key('queryParameters')).toMatchObject({ kind: 'fixed_collection', wrap: 'parameters' })
    expect(key('connectionId').kind).toBe('connection')
    const opt = (k: string) => key('options').fields!.find(x => x.key === k)!
    expect(opt('batching')).toMatchObject({ wrap: 'batch', multiple: false })
    expect(opt('redirect')).toMatchObject({ wrap: 'redirect', multiple: false })
    expect(opt('response')).toMatchObject({ wrap: 'response', multiple: false })
    expect(opt('pagination')).toMatchObject({ wrap: 'pagination', multiple: false })
    expect(key('method').options!.map(o => o.value)).toEqual(['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'])
    expect(JSON.stringify(f)).not.toMatch(/password|token|apiKey/i)
  })
  it('has the Code node sample for the mode', () => {
    const code = CORE_CORE_NODES['core.code'].fields.find(x => x.key === 'jsCode')!
    expect(code).toMatchObject({ kind: 'code', language: 'javascript', rows: 12 })
  })
})

describe('core.code', () => {
  it('runs the code for all items and logs', async () => {
    const ctx = fakeCtx('core.code', { language: 'javaScript', mode: 'runOnceForAllItems', jsCode: 'return $input.all()' }, items({ a: 1 }))
    vi.mocked(ctx.helpers.runCode).mockResolvedValue({ items: [{ json: { x: 1 } }], logs: ['one', 'two'] })
    const out = await run('core.code', ctx)
    expect(ctx.helpers.runCode).toHaveBeenCalledWith('return $input.all()', 'all', ctx.inputs[0])
    expect(jsons(out[0])).toEqual([{ x: 1 }])
    expect(ctx.log).toHaveBeenCalledWith('info', 'one')
    expect(ctx.log).toHaveBeenCalledWith('info', 'two')
  })
  it('runs once for each item', async () => {
    const ctx = fakeCtx('core.code', { mode: 'runOnceForEachItem', jsCode: 'return $input.item' }, items({ a: 1 }))
    await run('core.code', ctx)
    expect(ctx.helpers.runCode).toHaveBeenCalledWith('return $input.item', 'each', expect.anything())
  })
  it('has no Python', async () => {
    await expect(CORE_EXECUTORS['core.code'].run(fakeCtx('core.code', { language: 'pythonNative', jsCode: 'x' }, items({})))).rejects.toThrow('Python is not available')
  })
})

describe('core.httpRequest', () => {
  it('makes one request per item', async () => {
    const ctx = http({ method: 'GET' }, items({ a: 1 }, { a: 2 }), res({ r: 1 }), res({ r: 2 }))
    const out = await run('core.httpRequest', ctx)
    expect(calls(ctx)).toHaveLength(2)
    expect(calls(ctx)[0]).toMatchObject({ method: 'GET', url: 'https://api.test/x', responseFormat: 'auto' })
    expect(jsons(out[0])).toEqual([{ r: 1 }, { r: 2 }])
    expect(out[0][1].pairedItem).toEqual({ item: 1 })
  })
  it('rejects a missing or invalid URL', async () => {
    await expect(CORE_EXECUTORS['core.httpRequest'].run(http({ url: '' }))).rejects.toThrow(NodeError)
    await expect(CORE_EXECUTORS['core.httpRequest'].run(http({ url: 'ftp://x' }))).rejects.toThrow(/Invalid URL/)
  })
  it('uses a connection for auth', async () => {
    const ctx = http({ authentication: 'connection', connectionId: 'conn-1' })
    await run('core.httpRequest', ctx)
    expect(calls(ctx)[0].connectionId).toBe('conn-1')
    await expect(CORE_EXECUTORS['core.httpRequest'].run(http({ authentication: 'connection' }))).rejects.toThrow(/connection/)
  })

  describe('request parts', () => {
    it('sends query parameters as fields or JSON, with array formats', async () => {
      let ctx = http({ sendQuery: true, specifyQuery: 'keypair', queryParameters: { parameters: [{ name: 'a', value: '1' }, { name: '', value: 'skip' }] } })
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0].query).toEqual({ a: '1' })
      const arrays = (fmt?: string) => http({ sendQuery: true, specifyQuery: 'json', jsonQuery: '{"ids":[1,2],"q":"x"}', ...(fmt ? { options: { queryParameterArrays: fmt } } : {}) })
      ctx = arrays()
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0].query).toEqual({ 'ids[]': [1, 2], q: 'x' })
      ctx = arrays('indices')
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0].query).toEqual({ 'ids[0]': 1, 'ids[1]': 2, q: 'x' })
      ctx = arrays('repeat')
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0].query).toEqual({ ids: [1, 2], q: 'x' })
    })
    it('sends nothing when the switch is off', async () => {
      const ctx = http({ queryParameters: { parameters: [{ name: 'a', value: '1' }] }, headerParameters: { parameters: [{ name: 'h', value: '1' }] }, bodyParameters: { parameters: [{ name: 'b', value: '1' }] } })
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0]).not.toHaveProperty('query')
      expect(calls(ctx)[0]).not.toHaveProperty('headers')
      expect(calls(ctx)[0]).not.toHaveProperty('body')
    })
    it('sends headers as fields or JSON', async () => {
      let ctx = http({ sendHeaders: true, headerParameters: { parameters: [{ name: 'X-A', value: '1' }] } })
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0].headers).toEqual({ 'X-A': '1' })
      ctx = http({ sendHeaders: true, specifyHeaders: 'json', jsonHeaders: { 'X-B': 2 } })
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0].headers).toEqual({ 'X-B': '2' })
    })
    it('sends JSON and form bodies', async () => {
      let ctx = http({ method: 'POST', sendBody: true, contentType: 'json', specifyBody: 'keypair', bodyParameters: { parameters: [{ name: 'a', value: 1 }] } })
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0]).toMatchObject({ body: { a: 1 }, bodyType: 'json' })
      ctx = http({ method: 'POST', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: '{"deep":{"x":1}}' })
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0]).toMatchObject({ body: { deep: { x: 1 } }, bodyType: 'json' })
      ctx = http({ method: 'POST', sendBody: true, contentType: 'form-urlencoded', specifyBody: 'keypair', bodyParameters: { parameters: [{ name: 'f', value: 'v' }] } })
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0]).toMatchObject({ body: { f: 'v' }, bodyType: 'form' })
    })
    it('rejects JSON that does not parse', async () => {
      await expect(CORE_EXECUTORS['core.httpRequest'].run(http({ sendBody: true, specifyBody: 'json', jsonBody: '{' }))).rejects.toThrow(/not valid JSON/)
    })
    it('sends raw text and a binary body', async () => {
      let ctx = http({ method: 'POST', sendBody: true, contentType: 'raw', body: 'hi', rawContentType: 'text/plain' })
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0]).toMatchObject({ body: 'hi', bodyType: 'raw', contentType: 'text/plain' })
      const bin = { mimeType: 'image/png', data: 'AAAA' }
      ctx = http({ method: 'PUT', sendBody: true, contentType: 'binaryData', inputDataFieldName: 'file' }, [{ json: {}, binary: { file: bin } }])
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0]).toMatchObject({ body: bin, bodyType: 'binary', contentType: 'image/png' })
      await expect(CORE_EXECUTORS['core.httpRequest'].run(http({ sendBody: true, contentType: 'binaryData', inputDataFieldName: 'nope' }))).rejects.toThrow(/No binary data/)
    })
    it('sends multipart with files', async () => {
      const bin = { mimeType: 'text/plain', data: 'AAAA' }
      const ctx = http(
        { method: 'POST', sendBody: true, contentType: 'multipart-form-data', bodyParameters: { parameters: [{ parameterType: 'formData', name: 'a', value: '1' }, { parameterType: 'formBinaryData', name: 'upload', inputDataFieldName: 'doc' }] } },
        [{ json: {}, binary: { doc: bin } }],
      )
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0]).toMatchObject({ bodyType: 'multipart', body: { a: '1', upload: bin } })
    })
    it('maps timeout, redirects and response options', async () => {
      const ctx = http({ options: { timeout: 5000, redirect: { redirect: { followRedirects: false, maxRedirects: 3 } }, response: { response: { fullResponse: true, responseFormat: 'json' } } } })
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0]).toMatchObject({ timeoutMs: 5000, followRedirects: false, maxRedirects: 3, fullResponse: true, responseFormat: 'json' })
    })
  })

  describe('responses', () => {
    it('makes one item per element of a JSON array', async () => {
      const out = await run('core.httpRequest', http({}, items({}), res([{ id: 1 }, { id: 2 }, 'x'])))
      expect(jsons(out[0])).toEqual([{ id: 1 }, { id: 2 }, { data: 'x' }])
      expect(out[0].every(i => (i.pairedItem as { item: number }).item === 0)).toBe(true)
    })
    it('puts text under the output property', async () => {
      expect(jsons((await run('core.httpRequest', http({}, items({}), res('hello'))))[0])).toEqual([{ data: 'hello' }])
      expect(jsons((await run('core.httpRequest', http({ options: { response: { response: { outputPropertyName: 'body' } } } }, items({}), res('hello'))))[0])).toEqual([{ body: 'hello' }])
    })
    it('returns a file as binary', async () => {
      const bin = { mimeType: 'application/pdf', data: 'JVBER' }
      const out = await run('core.httpRequest', http({ options: { response: { response: { responseFormat: 'file', outputPropertyName: 'doc' } } } }, items({}), res(null, 200, { binary: bin })))
      expect(out[0][0].binary).toEqual({ doc: bin })
    })
    it('returns the full response', async () => {
      const out = await run('core.httpRequest', http({ options: { response: { response: { fullResponse: true } } } }, items({}), res([{ id: 1 }], 201, { headers: { 'x-a': '1' } })))
      expect(jsons(out[0])).toEqual([{ headers: { 'x-a': '1' }, statusCode: 201, body: [{ id: 1 }] }])
    })
    it('fails on an error status, with the body in the description', async () => {
      const err = await run('core.httpRequest', http({}, items({}), res({ message: 'nope' }, 404))).catch(e => e)
      expect(err).toBeInstanceOf(NodeError)
      expect(err.message).toMatch(/404/)
      expect(err.description).toContain('nope')
      expect(err.itemIndex).toBe(0)
    })
    it('keeps going on an error status with neverError', async () => {
      const out = await run('core.httpRequest', http({ options: { response: { response: { neverError: true } } } }, items({}), res({ message: 'nope' }, 500)))
      expect(jsons(out[0])).toEqual([{ message: 'nope' }])
    })
    it('wraps a network error with the item index', async () => {
      const ctx = http({}, items({}, {}))
      vi.mocked(ctx.helpers.httpRequest).mockResolvedValueOnce(res({})).mockRejectedValueOnce(new Error('ECONNRESET'))
      const err = await run('core.httpRequest', ctx).catch(e => e)
      expect(err).toBeInstanceOf(NodeError)
      expect(err.itemIndex).toBe(1)
      expect(err.message).toBe('ECONNRESET')
    })
  })

  describe('batching', () => {
    it('sends in batches and keeps order', async () => {
      const ctx = http({ options: { batching: { batch: { batchSize: 2, batchInterval: 0 } } } }, items({ n: 0 }, { n: 1 }, { n: 2 }))
      vi.mocked(ctx.helpers.httpRequest).mockImplementation(async o => res({ url: o.url }))
      const out = await run('core.httpRequest', ctx)
      expect(calls(ctx)).toHaveLength(3)
      expect(out[0]).toHaveLength(3)
      expect(out[0].map(i => (i.pairedItem as { item: number }).item)).toEqual([0, 1, 2])
    })
  })

  describe('pagination', () => {
    const page = (cfg: Record<string, unknown>) => ({ options: { pagination: { pagination: cfg } } })
    // The test context evaluates these stand-ins for n8n expressions.
    const evaluate = (expr: string, _i: number, x: Record<string, unknown> = {}): unknown => {
      const r = x.$response as { body: { next?: string; done?: boolean } } | undefined
      if (expr === 'PAGE') return (x.$pageCount as number) + 1
      if (expr === 'NEXT') return r?.body?.next
      if (expr === 'DONE') return r?.body?.done
      if (expr === 'NEEDS_RESPONSE') return (r as unknown as { body: { cursor: string } }).body.cursor
      return expr
    }
    const paged = (cfg: Record<string, unknown>, ...responses: HttpResponse[]) => {
      const ctx = fakeCtx('core.httpRequest', { url: 'https://api.test/list', ...page(cfg) }, items({}), { evaluate })
      responses.forEach(r => vi.mocked(ctx.helpers.httpRequest).mockResolvedValueOnce(r))
      return ctx
    }
    const pageParam = { type: 'qs', name: 'page', value: 'PAGE' }

    it('updates a parameter until the response is empty', async () => {
      const ctx = paged({ paginationMode: 'updateAParameterInEachRequest', parameters: { parameters: [pageParam] }, paginationCompleteWhen: 'responseIsEmpty' }, res([{ id: 1 }]), res([{ id: 2 }]), res([]))
      const out = await run('core.httpRequest', ctx)
      expect(jsons(out[0])).toEqual([{ id: 1 }, { id: 2 }])
      expect(calls(ctx).map(c => c.query)).toEqual([{ page: 1 }, { page: 2 }, { page: 3 }])
    })
    it('updates headers and body parameters', async () => {
      const ctx = paged(
        { paginationMode: 'updateAParameterInEachRequest', parameters: { parameters: [{ type: 'headers', name: 'X-Page', value: 'PAGE' }, { type: 'body', name: 'page', value: 'PAGE' }] }, paginationCompleteWhen: 'responseIsEmpty' },
        res([{ id: 1 }]),
        res([]),
      )
      const ctx2 = ctx
      await run('core.httpRequest', ctx2)
      expect(calls(ctx2)[1]).toMatchObject({ headers: { 'X-Page': '2' }, body: { page: 2 } })
    })
    it('limits the pages fetched', async () => {
      const ctx = paged({ paginationMode: 'updateAParameterInEachRequest', parameters: { parameters: [pageParam] }, paginationCompleteWhen: 'responseIsEmpty', limitPagesFetched: true, maxRequests: 2 }, res([{ id: 1 }]), res([{ id: 2 }]), res([{ id: 3 }]))
      const out = await run('core.httpRequest', ctx)
      expect(calls(ctx)).toHaveLength(2)
      expect(out[0]).toHaveLength(2)
    })
    it('stops on a status code without failing', async () => {
      const ctx = paged({ paginationMode: 'updateAParameterInEachRequest', parameters: { parameters: [pageParam] }, paginationCompleteWhen: 'receiveSpecificStatusCodes', statusCodesWhenComplete: '404, 410' }, res([{ id: 1 }]), res({ error: 'gone' }, 404))
      const out = await run('core.httpRequest', ctx)
      expect(jsons(out[0])).toEqual([{ id: 1 }])
    })
    it('stops when an expression says so', async () => {
      const ctx = paged({ paginationMode: 'updateAParameterInEachRequest', parameters: { parameters: [pageParam] }, paginationCompleteWhen: 'other', completeExpression: 'DONE' }, res({ rows: 1, done: false }), res({ rows: 2, done: true }), res({ rows: 3 }))
      const out = await run('core.httpRequest', ctx)
      expect(calls(ctx)).toHaveLength(2)
      expect(out[0]).toHaveLength(2)
    })
    it('follows the next URL in the response', async () => {
      const ctx = paged({ paginationMode: 'responseContainsNextURL', nextURL: 'NEXT' }, res({ items: [1], next: 'https://api.test/list?p=2' }), res({ items: [2], next: null }))
      const out = await run('core.httpRequest', ctx)
      expect(calls(ctx).map(c => c.url)).toEqual(['https://api.test/list', 'https://api.test/list?p=2'])
      expect(out[0]).toHaveLength(2)
    })
    it('leaves out a parameter that needs a response on the first request', async () => {
      const ctx = paged({ paginationMode: 'updateAParameterInEachRequest', parameters: { parameters: [{ type: 'qs', name: 'cursor', value: 'NEEDS_RESPONSE' }] }, paginationCompleteWhen: 'responseIsEmpty' }, res([]))
      await run('core.httpRequest', ctx)
      expect(calls(ctx)[0].query).toEqual({})
    })
    it('fails on an error status when it is not a stop code', async () => {
      const ctx = paged({ paginationMode: 'updateAParameterInEachRequest', parameters: { parameters: [pageParam] } }, res({}, 500))
      await expect(CORE_EXECUTORS['core.httpRequest'].run(ctx)).rejects.toThrow(NodeError)
    })
    it('is off by default', async () => {
      const ctx = http({}, items({}), res([{ id: 1 }]))
      await run('core.httpRequest', ctx)
      expect(calls(ctx)).toHaveLength(1)
    })
  })
})

describe('core.graphql', () => {
  const gql = (config: Record<string, unknown>, response: HttpResponse = res({ data: { hero: 'r2' } }), ins: Item[] = items({})) => {
    const ctx = fakeCtx('core.graphql', { endpoint: 'https://api.test/graphql', query: '{ hero }', ...config }, ins)
    vi.mocked(ctx.helpers.httpRequest).mockResolvedValue(response)
    return ctx
  }
  it('posts raw GraphQL by default', async () => {
    const ctx = gql({})
    const out = await run('core.graphql', ctx)
    expect(calls(ctx)[0]).toMatchObject({ method: 'POST', url: 'https://api.test/graphql', body: '{ hero }', bodyType: 'raw', contentType: 'application/graphql', responseFormat: 'json' })
    expect(jsons(out[0])).toEqual([{ data: { hero: 'r2' } }])
    expect(out[0][0].pairedItem).toEqual({ item: 0 })
  })
  it('posts a JSON body with variables and an operation name', async () => {
    const ctx = gql({ requestFormat: 'json', variables: '{"id":1}', operationName: 'Hero' })
    await run('core.graphql', ctx)
    expect(calls(ctx)[0]).toMatchObject({ bodyType: 'json', body: { query: '{ hero }', variables: { id: 1 }, operationName: 'Hero' } })
  })
  it('sends GET queries as parameters', async () => {
    const ctx = gql({ requestMethod: 'GET', variables: { id: 1 } })
    await run('core.graphql', ctx)
    expect(calls(ctx)[0]).toMatchObject({ method: 'GET', query: { query: '{ hero }', variables: '{"id":1}' } })
  })
  it('adds headers and a connection', async () => {
    const ctx = gql({ headerParametersUi: { parameter: [{ name: 'X-A', value: '1' }] }, authentication: 'connection', connectionId: 'c1' })
    await run('core.graphql', ctx)
    expect(calls(ctx)[0]).toMatchObject({ headers: { 'X-A': '1' }, connectionId: 'c1' })
  })
  it('returns a string response under the data property', async () => {
    const ctx = gql({ responseFormat: 'string', dataPropertyName: 'raw' }, res('{"data":1}'))
    const out = await run('core.graphql', ctx)
    expect(calls(ctx)[0].responseFormat).toBe('text')
    expect(jsons(out[0])).toEqual([{ raw: '{"data":1}' }])
  })
  it('fails when the response has GraphQL errors or the status is bad', async () => {
    const err = await run('core.graphql', gql({}, res({ errors: [{ message: 'bad field' }] }))).catch(e => e)
    expect(err).toBeInstanceOf(NodeError)
    expect(err.message).toBe('GraphQL Error')
    expect(err.description).toContain('bad field')
    await expect(CORE_EXECUTORS['core.graphql'].run(gql({}, res('oops', 500)))).rejects.toThrow(/500/)
  })
  it('checks endpoint and query', async () => {
    await expect(CORE_EXECUTORS['core.graphql'].run(gql({ endpoint: 'nope' }))).rejects.toThrow(/Invalid endpoint/)
    await expect(CORE_EXECUTORS['core.graphql'].run(gql({ query: ' ' }))).rejects.toThrow(/query/)
  })
  it('runs once per item', async () => {
    const ctx = gql({}, undefined, items({}, {}))
    expect((await run('core.graphql', ctx))[0]).toHaveLength(2)
  })
})

describe('core.rssFeedRead', () => {
  const RSS = `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>T</title>
<item><title>First</title><link>https://x.test/1</link><pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate><guid isPermaLink="false">g1</guid><category>a</category><category>b</category><dc:creator>Ann</dc:creator><description>&lt;p&gt;Hello &lt;b&gt;world&lt;/b&gt;&lt;/p&gt;</description></item>
<item><title>Second</title><link>https://x.test/2</link></item></channel></rss>`
  const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><title>F</title><entry><title>Atom One</title><link rel="self" href="https://x.test/self"/><link rel="alternate" href="https://x.test/a"/><id>urn:1</id><updated>2024-02-01T00:00:00Z</updated><summary>Short text</summary><category term="news"/><author><name>Bob</name></author></entry></feed>`
  const feed = (body: unknown, status = 200, url = 'https://x.test/feed') => {
    const ctx = fakeCtx('core.rssFeedRead', { url }, items({}))
    vi.mocked(ctx.helpers.httpRequest).mockResolvedValue(res(body, status))
    return ctx
  }
  it('reads RSS 2.0 entries', async () => {
    const ctx = feed(RSS)
    const out = await run('core.rssFeedRead', ctx)
    expect(calls(ctx)[0]).toMatchObject({ method: 'GET', url: 'https://x.test/feed', responseFormat: 'text' })
    expect(jsons(out[0])).toEqual([
      { title: 'First', link: 'https://x.test/1', pubDate: 'Mon, 01 Jan 2024 10:00:00 GMT', isoDate: '2024-01-01T10:00:00.000Z', content: '<p>Hello <b>world</b></p>', contentSnippet: 'Hello world', guid: 'g1', categories: ['a', 'b'], creator: 'Ann' },
      { title: 'Second', link: 'https://x.test/2' },
    ])
  })
  it('reads a feed with a single entry', async () => {
    const out = await run('core.rssFeedRead', feed('<rss><channel><item><title>Only</title></item></channel></rss>'))
    expect(jsons(out[0])).toEqual([{ title: 'Only' }])
  })
  it('reads Atom entries', async () => {
    const out = await run('core.rssFeedRead', feed(ATOM))
    expect(jsons(out[0])).toEqual([{ title: 'Atom One', link: 'https://x.test/a', pubDate: '2024-02-01T00:00:00Z', isoDate: '2024-02-01T00:00:00.000Z', content: 'Short text', contentSnippet: 'Short text', guid: 'urn:1', categories: ['news'], creator: 'Bob' }])
  })
  it('rejects things that are not feeds, bad statuses and bad URLs', async () => {
    await expect(CORE_EXECUTORS['core.rssFeedRead'].run(feed('<html><body>hi</body></html>'))).rejects.toThrow(/RSS or Atom/)
    await expect(CORE_EXECUTORS['core.rssFeedRead'].run(feed('x', 503))).rejects.toThrow(/503/)
    await expect(CORE_EXECUTORS['core.rssFeedRead'].run(feed(RSS, 200, 'nope'))).rejects.toThrow(/Invalid URL/)
  })
})

describe('core.emailSend', () => {
  const ATTR = 'This email was sent automatically with Jeffi Stores workflows'
  const mail = async (config: Record<string, unknown>, ins: Item[] = items({ a: 1 })) => {
    const ctx = fakeCtx('core.emailSend', { toEmail: 'to@x.test', subject: 'Hi', text: 'plain', html: '<p>rich</p>', ...config }, ins)
    const out = await run('core.emailSend', ctx)
    return { ctx, out, sent: vi.mocked(ctx.helpers.sendEmail).mock.calls.map(c => c[0]) }
  }
  it('sends html by default, with the attribution', async () => {
    const { sent, out } = await mail({})
    expect(sent[0]).toMatchObject({ to: 'to@x.test', subject: 'Hi' })
    expect(sent[0].html).toBe(`<p>rich</p><br><br><em>${ATTR}</em>`)
    expect(sent[0].text).toBeUndefined()
    expect(out[0][0]).toEqual({ json: { success: true, messageId: 'm1' }, pairedItem: { item: 0 } })
  })
  it('sends text only, or both', async () => {
    const t = (await mail({ emailFormat: 'text' })).sent[0]
    expect(t.text).toBe(`plain\n\n---\n${ATTR}`)
    expect(t.html).toBeUndefined()
    const b = (await mail({ emailFormat: 'both' })).sent[0]
    expect(b.text).toBeDefined()
    expect(b.html).toBeDefined()
  })
  it('can leave the attribution out', async () => {
    const { sent } = await mail({ emailFormat: 'both', options: { appendAttribution: false } })
    expect(sent[0]).toMatchObject({ text: 'plain', html: '<p>rich</p>' })
  })
  it('adds from, cc, bcc and reply-to', async () => {
    const { sent } = await mail({ fromEmail: 'Me <me@x.test>', options: { ccEmail: 'cc@x.test', bccEmail: 'bcc@x.test', replyTo: 'r@x.test' } })
    expect(sent[0]).toMatchObject({ from: 'Me <me@x.test>', cc: 'cc@x.test', bcc: 'bcc@x.test', replyTo: 'r@x.test' })
  })
  it('attaches binary fields', async () => {
    const bin = { mimeType: 'text/plain', data: 'AAAA', fileName: 'a.txt' }
    const { sent } = await mail({ options: { attachments: 'doc, other' } }, [{ json: {}, binary: { doc: bin, other: bin } }])
    expect(sent[0].attachments).toEqual([bin, bin])
    await expect(mail({ options: { attachments: 'nope' } })).rejects.toThrow(/No binary data/)
  })
  it('sends one email per item and needs a recipient', async () => {
    expect((await mail({}, items({}, {}))).sent).toHaveLength(2)
    await expect(mail({ toEmail: '' })).rejects.toThrow(NodeError)
  })
  it('reports no message id in a dry run', async () => {
    const ctx = fakeCtx('core.emailSend', { toEmail: 'to@x.test' }, items({}))
    vi.mocked(ctx.helpers.sendEmail).mockResolvedValue({ id: null })
    expect(jsons((await run('core.emailSend', ctx))[0])).toEqual([{ success: true, messageId: null }])
  })
})

describe('core.debugHelper', () => {
  const dbg = (config: Record<string, unknown>, ins: Item[] = items({ a: 1 })) => run('core.debugHelper', fakeCtx('core.debugHelper', config, ins))
  it('does nothing', async () => expect(jsons((await dbg({ category: 'doNothing' }))[0])).toEqual([{ a: 1 }]))
  it.each(['NodeApiError', 'NodeOperationError', 'Error'])('throws %s', async type => {
    const err = await dbg({ category: 'throwError', throwErrorType: type, throwErrorMessage: 'bad' }).catch(e => e)
    expect(err).toBeInstanceOf(NodeError)
    expect(err.message).toBe('bad')
    expect(err.description).toBe(type)
  })
  const data = async (type: string, extra: Record<string, unknown> = {}) => jsons((await dbg({ category: 'randomData', randomDataType: type, randomDataCount: 5, randomDataSeed: 's1', ...extra }))[0])
  it('makes 10 items by default', async () => expect((await dbg({ category: 'randomData', randomDataType: 'uuid' }))[0]).toHaveLength(10))
  it('repeats with a seed and differs between seeds', async () => {
    expect(await data('user')).toEqual(await data('user'))
    expect(await data('user')).not.toEqual(await data('user', { randomDataSeed: 's2' }))
    const a = await data('uuid', { randomDataSeed: '' })
    const b = await data('uuid', { randomDataSeed: '' })
    expect(a).not.toEqual(b)
  })
  it.each([
    ['address', ['street', 'city', 'postalCode', 'country']],
    ['coordinates', ['latitude', 'longitude']],
    ['email', ['email']],
    ['ipv4', ['ipv4']],
    ['ipv6', ['ipv6']],
    ['macAddress', ['macAddress']],
    ['nanoids', ['nanoid']],
    ['url', ['url']],
    ['user', ['uuid', 'firstName', 'lastName', 'email']],
    ['uuid', ['uuid']],
    ['semver', ['semver']],
  ])('generates %s', async (type, keys) => {
    const rows = await data(type as string)
    expect(rows).toHaveLength(5)
    expect(Object.keys(rows[0]).sort()).toEqual([...(keys as string[])].sort())
  })
  it('makes well-formed values', async () => {
    expect((await data('uuid'))[0].uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect((await data('ipv4'))[0].ipv4).toMatch(/^\d{1,3}(\.\d{1,3}){3}$/)
    expect((await data('macAddress'))[0].macAddress).toMatch(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/)
    expect((await data('semver'))[0].semver).toMatch(/^\d+\.\d+\.\d+$/)
    expect((await data('email'))[0].email).toMatch(/^[^@]+@[^@]+\.[a-z]+$/)
    expect((await data('url'))[0].url).toMatch(/^https:\/\//)
  })
  it('uses the nanoid alphabet and length', async () => {
    const rows = await data('nanoids', { nanoidAlphabet: 'ab', nanoidLength: 12 })
    for (const r of rows) expect(r.nanoid).toMatch(/^[ab]{12}$/)
  })
  it('rejects an unknown data type', async () => {
    await expect(dbg({ category: 'randomData', randomDataType: 'zzz' })).rejects.toThrow(NodeError)
  })
})

// ---- triggers ----

function trigger(type: string, config: Record<string, unknown>, data: Record<string, unknown>, over: Partial<ItemsContext> = {}): ItemsContext {
  const base = fakeCtx(type, config, [])
  return fakeCtx(type, config, [], { run: { ...base.run, context: { trigger: { kind: 'test', data }, vars: {}, nodes: {} } } as ItemsContext['run'], ...over })
}
const fire = async (type: string, ctx: ItemsContext) => outputs(await TRIGGER_EXECUTORS[type].run(ctx))[0]

describe('trigger manifest', () => {
  it('describes every trigger as an items trigger with an executor', () => {
    for (const spec of Object.values(CORE_TRIGGER_NODES)) {
      expect(spec).toMatchObject({ items: true, trigger: true, category: 'trigger', group: 'Triggers', app: 'Core', needsContact: false, ports: ['out'] })
      expect(spec.n8nType).toMatch(/^(n8n-nodes-base|@n8n\/n8n-nodes-langchain)\./)
    }
    expect(Object.keys(TRIGGER_EXECUTORS).sort()).toEqual(Object.keys(CORE_TRIGGER_NODES).sort())
  })
  it('keeps n8n shapes for the schedule rule and the form fields', () => {
    const rule = CORE_TRIGGER_NODES['core.scheduleTrigger'].fields[0]
    expect(rule).toMatchObject({ key: 'rule', kind: 'fixed_collection', wrap: 'interval' })
    expect(rule.fields!.map(f => f.key)).toEqual(['field', 'secondsInterval', 'minutesInterval', 'hoursInterval', 'daysInterval', 'weeksInterval', 'monthsInterval', 'triggerAtDay', 'triggerAtDayOfMonth', 'triggerAtHour', 'triggerAtMinute', 'expression'])
    const form = CORE_TRIGGER_NODES['core.formTrigger'].fields.find(f => f.key === 'formFields')!
    expect(form.wrap).toBe('values')
    expect(form.fields!.map(f => f.key)).toEqual(['fieldLabel', 'fieldType', 'placeholder', 'requiredField', 'fieldOptions', 'multiselect', 'acceptFileTypes', 'multipleFiles', 'html', 'fieldName', 'fieldValue'])
    const hook = CORE_TRIGGER_NODES['core.webhook'].fields
    expect(hook.find(f => f.key === 'connectionId')?.kind).toBe('connection')
    expect(hook.find(f => f.key === 'options')?.fields?.map(f => f.key)).toEqual(['allowedOrigins', 'binaryPropertyName', 'ignoreBots', 'ipWhitelist', 'noResponseBody', 'rawBody', 'responseContentType', 'responseHeaders', 'responsePropertyName'])
  })
})

describe('scheduleRulesToCron', () => {
  const cron = (...rows: Record<string, unknown>[]) => scheduleRulesToCron({ interval: rows })
  it('defaults to midnight daily', () => {
    expect(scheduleRulesToCron(undefined)).toEqual(['0 0 * * *'])
    expect(cron()).toEqual(['0 0 * * *'])
  })
  it('handles seconds', () => {
    expect(cron({ field: 'seconds', secondsInterval: 30 })).toEqual(['*/30 * * * * *'])
    expect(cron({ field: 'seconds', secondsInterval: 1 })).toEqual(['* * * * * *'])
    expect(cron({ field: 'seconds', secondsInterval: 120 })).toEqual(['0 */2 * * * *'])
  })
  it('handles minutes', () => {
    expect(cron({ field: 'minutes', minutesInterval: 10 })).toEqual(['*/10 * * * *'])
    expect(cron({ field: 'minutes', minutesInterval: 120 })).toEqual(['0 */2 * * *'])
  })
  it('handles hours', () => {
    expect(cron({ field: 'hours', hoursInterval: 1, triggerAtMinute: 15 })).toEqual(['15 * * * *'])
    expect(cron({ field: 'hours', hoursInterval: 4, triggerAtMinute: 15 })).toEqual(['15 */4 * * *'])
    expect(cron({ field: 'hours', hoursInterval: 48 })).toEqual(['0 0 */2 * *'])
  })
  it('handles days', () => {
    expect(cron({ field: 'days', daysInterval: 1, triggerAtHour: 9, triggerAtMinute: 30 })).toEqual(['30 9 * * *'])
    expect(cron({ field: 'days', daysInterval: 2, triggerAtHour: 9, triggerAtMinute: 30 })).toEqual(['30 9 */2 * *'])
  })
  it('handles weeks', () => {
    expect(cron({ field: 'weeks', triggerAtDay: ['3', '1', '1'], triggerAtHour: 8 })).toEqual(['0 8 * * 1,3'])
  })
  it('handles months', () => {
    expect(cron({ field: 'months', triggerAtDayOfMonth: 15 })).toEqual(['0 0 15 * *'])
    expect(cron({ field: 'months', triggerAtDayOfMonth: 15, monthsInterval: 3, triggerAtHour: 6, triggerAtMinute: 5 })).toEqual(['5 6 15 */3 *'])
  })
  it('passes a cron expression through and skips an empty one', () => {
    expect(cron({ field: 'cronExpression', expression: ' 0 9 * * 1-5 ' }, { field: 'cronExpression', expression: '' })).toEqual(['0 9 * * 1-5'])
  })
  it('returns one string per rule and accepts the bare rows', () => {
    expect(cron({ field: 'minutes', minutesInterval: 5 }, { field: 'days', daysInterval: 1 })).toEqual(['*/5 * * * *', '0 0 * * *'])
    expect(scheduleRulesToCron([{ field: 'minutes', minutesInterval: 5 }])).toEqual(['*/5 * * * *'])
  })
})

describe('triggers', () => {
  it('manual trigger emits one empty item', async () => {
    expect(await fire('core.manualTrigger', trigger('core.manualTrigger', {}, {}))).toEqual([{ json: {} }])
  })

  it('schedule trigger builds the readable fields in the workflow time zone', async () => {
    const [item] = await fire('core.scheduleTrigger', trigger('core.scheduleTrigger', {}, { timestamp: '2026-12-12T10:00:00.000Z' }))
    expect(item.json).toEqual({
      timestamp: '2026-12-12T15:30:00.000+05:30',
      'Readable date': 'December 12th 2026, 3:30:00 pm',
      'Readable time': '3:30:00 pm',
      'Day of week': 'Saturday',
      Year: '2026',
      Month: 'December',
      'Day of month': '12',
      Hour: '15',
      Minute: '30',
      Second: '00',
      Timezone: 'Asia/Kolkata (UTC+05:30)',
    })
  })
  it('schedule trigger uses the clock when no timestamp is given, and ordinal suffixes', async () => {
    const [a] = await fire('core.scheduleTrigger', trigger('core.scheduleTrigger', {}, {}))
    expect(a.json.timestamp).toBe('2026-12-12T15:30:00.000+05:30')
    const dates: [string, string][] = [['2026-01-01', '1st'], ['2026-01-02', '2nd'], ['2026-01-03', '3rd'], ['2026-01-04', '4th'], ['2026-01-11', '11th'], ['2026-01-22', '22nd']]
    for (const [d, want] of dates) {
      const [it] = await fire('core.scheduleTrigger', trigger('core.scheduleTrigger', {}, { timestamp: `${d}T12:00:00Z` }))
      expect(String(it.json['Readable date'])).toContain(`January ${want} 2026`)
    }
  })

  it('webhook trigger emits the request', async () => {
    const data = { headers: { h: '1' }, params: { id: '7' }, query: { q: 'x' }, body: { b: 1 }, webhookUrl: 'https://hook.test/w', executionMode: 'test' }
    expect((await fire('core.webhook', trigger('core.webhook', {}, data)))[0].json).toEqual(data)
    expect((await fire('core.webhook', trigger('core.webhook', {}, {})))[0].json).toEqual({ headers: {}, params: {}, query: {}, body: {} })
  })

  it('form trigger emits the submitted fields', async () => {
    const config = { formFields: { values: [{ fieldLabel: 'Age', fieldType: 'number' }, { fieldType: 'hiddenField', fieldName: 'src' }] } }
    const [item] = await fire('core.formTrigger', trigger('core.formTrigger', config, { Name: 'Ann', Age: '30', src: 'ad', submittedAt: '2026-01-01T00:00:00.000Z', formMode: 'production' }))
    expect(item.json).toEqual({ Name: 'Ann', Age: 30, src: 'ad', submittedAt: '2026-01-01T00:00:00.000Z', formMode: 'production' })
    const [def] = await fire('core.formTrigger', trigger('core.formTrigger', {}, { Name: 'Ann' }))
    expect(def.json).toEqual({ Name: 'Ann', submittedAt: '2026-12-12T10:00:00.000Z', formMode: 'test' })
  })

  describe('executeWorkflowTrigger', () => {
    it('passes everything through', async () => {
      const out = await fire('core.executeWorkflowTrigger', trigger('core.executeWorkflowTrigger', { inputSource: 'passthrough' }, { items: items({ a: 1 }, { a: 2 }) }))
      expect(jsons(out)).toEqual([{ a: 1 }, { a: 2 }])
      expect(out[1].pairedItem).toEqual({ item: 1 })
      expect(jsons(await fire('core.executeWorkflowTrigger', trigger('core.executeWorkflowTrigger', { inputSource: 'passthrough' }, { x: 1 })))).toEqual([{ x: 1 }])
    })
    it('narrows and converts declared inputs', async () => {
      const config = { inputSource: 'workflowInputs', workflowInputs: { values: [{ name: 'n', type: 'number' }, { name: 's', type: 'string' }, { name: 'b', type: 'boolean' }, { name: 'l', type: 'array' }, { name: 'o', type: 'object' }, { name: 'any', type: 'any' }, { name: 'missing', type: 'string' }] } }
      const out = await fire('core.executeWorkflowTrigger', trigger('core.executeWorkflowTrigger', config, { items: items({ n: '5', s: 7, b: 'true', l: '[1,2]', o: '{"a":1}', any: { z: 1 }, extra: 'drop' }) }))
      expect(jsons(out)).toEqual([{ n: 5, s: '7', b: true, l: [1, 2], o: { a: 1 }, any: { z: 1 }, missing: null }])
    })
    it('fails on a value of the wrong type, with the item index', async () => {
      const config = { inputSource: 'workflowInputs', workflowInputs: { values: [{ name: 'n', type: 'number' }] } }
      const err = await fire('core.executeWorkflowTrigger', trigger('core.executeWorkflowTrigger', config, { items: items({ n: 1 }, { n: 'abc' }) })).catch(e => e)
      expect(err).toBeInstanceOf(NodeError)
      expect(err.itemIndex).toBe(1)
      const bool = { inputSource: 'workflowInputs', workflowInputs: { values: [{ name: 'b', type: 'boolean' }] } }
      await expect(fire('core.executeWorkflowTrigger', trigger('core.executeWorkflowTrigger', bool, { items: items({ b: 'maybe' }) }))).rejects.toThrow(NodeError)
    })
    it('takes its inputs from a JSON example', async () => {
      const config = { inputSource: 'jsonExample', jsonExample: '{"id": 1, "tags": [], "name": "x"}' }
      const out = await fire('core.executeWorkflowTrigger', trigger('core.executeWorkflowTrigger', config, { items: items({ id: '9', tags: '["a"]', name: 4, junk: 1 }) }))
      expect(jsons(out)).toEqual([{ id: 9, tags: ['a'], name: '4' }])
      await expect(fire('core.executeWorkflowTrigger', trigger('core.executeWorkflowTrigger', { inputSource: 'jsonExample', jsonExample: '{' }, { items: items({}) }))).rejects.toThrow(NodeError)
    })
  })

  it('error trigger emits the failure', async () => {
    const data = { execution: { id: 'e1', error: { message: 'boom' } }, workflow: { id: 'w1', name: 'Flow' } }
    expect(jsons(await fire('core.errorTrigger', trigger('core.errorTrigger', {}, data)))).toEqual([data])
  })
})
