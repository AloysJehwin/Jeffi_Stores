import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), startRun: vi.fn(), http: vi.fn(), store: { data: {} as Record<string, unknown>, save: vi.fn() } }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: (...a: unknown[]) => h.startRun(...a) }))
vi.mock('@controller/lib/outreach/workflows/items/http', () => ({ itemsHttpRequest: (...a: unknown[]) => h.http(...a) }))
vi.mock('@controller/lib/outreach/workflows/items/runtime', () => ({ staticData: async () => h.store }))

import { TRIGGER_EXECUTORS, pollTimesToCron } from '@controller/lib/outreach/workflows/items/nodes/triggers'
import { pollRssTrigger } from '@controller/lib/outreach/workflows/items/rss-trigger'
import { rssScheduleSpec } from '@controller/lib/outreach/workflows/schedules'
import type { WorkflowRunRow } from '@controller/lib/outreach/workflows/types'
import { fakeCtx } from './fake-ctx'

const FEED = `<?xml version="1.0"?><rss><channel>
<item><title>New</title><link>https://x.test/3</link><pubDate>Sat, 12 Dec 2026 09:00:00 GMT</pubDate></item>
<item><title>Mid</title><link>https://x.test/2</link><pubDate>Fri, 11 Dec 2026 09:00:00 GMT</pubDate></item>
<item><title>Old</title><link>https://x.test/1</link><pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate></item>
</channel></rss>`
const node = { id: 'rss', type: 'core.rssFeedReadTrigger', config: { feedUrl: 'https://x.test/feed', pollTimes: { item: [{ mode: 'everyHour', minute: 5 }] } } }
const NOW = new Date('2026-12-12T10:00:00Z')

beforeEach(() => {
  vi.clearAllMocks()
  h.store.data = {}
  h.query.mockResolvedValue({ rows: [{ graph: { nodes: [node], edges: [] } }] })
  h.http.mockResolvedValue({ status: 200, headers: {}, body: FEED })
  h.startRun.mockResolvedValue({ run: { id: 'r1' } })
})

describe('RSS Feed Trigger', () => {
  it('turns n8n poll times into crons', () => {
    expect(
      pollTimesToCron({
        item: [
          { mode: 'everyMinute' },
          { mode: 'everyHour', minute: 5 },
          { mode: 'everyDay', hour: 9, minute: 30 },
          { mode: 'everyWeek', weekday: '1', hour: 8 },
          { mode: 'everyMonth', dayOfMonth: 15 },
          { mode: 'everyX', value: 15, unit: 'minutes' },
          { mode: 'everyX', value: 6, unit: 'hours' },
          { mode: 'custom', cronExpression: '0 9 * * 1-5' },
        ],
      })
    ).toEqual(['* * * * *', '5 * * * *', '30 9 * * *', '0 8 * * 1', '0 14 15 * *', '*/15 * * * *', '0 */6 * * *', '0 9 * * 1-5'])
  })

  it('schedules polls only with a feed URL', async () => {
    expect(await rssScheduleSpec(node, 'Asia/Kolkata')).toEqual({ spec: { mode: 'crons', crons: ['5 * * * *'], poll: 'rss' }, tz: 'Asia/Kolkata' })
    expect(await rssScheduleSpec({ config: { ...node.config, feedUrl: '' } }, 'Asia/Kolkata')).toEqual({ error: expect.stringMatching(/feed URL/) })
  })

  it('outputs the entries a poll handed over, or the newest entry when run by hand', async () => {
    const run = { id: 'r', is_test: false, context: { trigger: { data: { items: [{ title: 'A' }, { title: 'B' }] } } } } as unknown as WorkflowRunRow
    const polled = await TRIGGER_EXECUTORS['core.rssFeedReadTrigger'].run(fakeCtx('core.rssFeedReadTrigger', node.config, [], { run }))
    expect(polled).toEqual({ kind: 'output', outputs: [[{ json: { title: 'A' } }, { json: { title: 'B' } }]] })
    const ctx = fakeCtx('core.rssFeedReadTrigger', node.config, [])
    vi.mocked(ctx.helpers.httpRequest).mockResolvedValue({ status: 200, headers: {}, body: FEED })
    const manual = await TRIGGER_EXECUTORS['core.rssFeedReadTrigger'].run(ctx)
    expect(manual.kind === 'output' && manual.outputs[0].map(i => i.json.title)).toEqual(['New'])
  })

  it('notes the time on the first poll and starts nothing', async () => {
    expect(await pollRssTrigger('wf', 'rss', NOW, NOW)).toEqual({ status: 'none' })
    expect(h.startRun).not.toHaveBeenCalled()
    expect(h.store.data.lastTimeChecked).toBe(NOW.toISOString())
    expect(h.store.save).toHaveBeenCalled()
  })

  it('starts one run with the entries newer than the last one seen, then remembers the newest', async () => {
    h.store.data = { lastItemDate: '2026-12-05T00:00:00.000Z' }
    expect(await pollRssTrigger('wf', 'rss', NOW, NOW)).toEqual({ status: 'started', runId: 'r1' })
    const arg = h.startRun.mock.calls[0][0]
    expect(arg).toMatchObject({ workflowId: 'wf', startNodeId: 'rss', source: 'schedule', sourceRef: `rss:rss:${NOW.toISOString()}`, advance: false })
    expect(arg.triggerData.items.map((e: { title: string }) => e.title)).toEqual(['New', 'Mid'])
    expect(h.store.data.lastItemDate).toBe('2026-12-12T09:00:00.000Z')
  })

  it('skips a node that is gone or disabled', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ graph: { nodes: [{ ...node, disabled: true }], edges: [] } }] })
    expect(await pollRssTrigger('wf', 'rss', NOW, NOW)).toEqual({ status: 'skipped' })
    expect(h.http).not.toHaveBeenCalled()
  })
})
