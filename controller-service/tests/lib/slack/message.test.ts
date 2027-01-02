import { describe, expect, it } from 'vitest'
import { slackMessage } from '@controller/lib/slack/message'

const base = { title: 'Welcome calls: Completed', url: 'https://controller.example/workflows/executions/e1', sender: 'Asha' }
const texts = (blocks: any[]) => JSON.stringify(blocks)

describe('a page as a Slack message', () => {
  it('has the title, the note, the figures, the rows and a button back to the page', () => {
    const { text, blocks } = slackMessage({
      ...base,
      note: 'Please look at the failed one',
      details: [
        { heading: 'Progress', facts: [['Completed', '18'], ['Failed', '1']] },
        { heading: 'Runs', columns: ['Contact', 'Status', 'Outcome'], rows: [['Ravi', 'Failed', 'No answer'], ['Meera', 'Completed', '']], more: 7 },
      ],
    })
    expect(text).toBe('Welcome calls: Completed')
    expect(blocks[0]).toEqual({ type: 'header', text: { type: 'plain_text', text: 'Welcome calls: Completed', emoji: false } })
    expect(blocks[1]).toEqual({ type: 'section', text: { type: 'mrkdwn', text: 'Please look at the failed one' } })
    expect(blocks[3]).toEqual({ type: 'section', fields: [{ type: 'mrkdwn', text: '*Completed*\n18' }, { type: 'mrkdwn', text: '*Failed*\n1' }] })
    expect((blocks[4] as any).text.text).toBe('*Runs*\n*Ravi* · Status: Failed · Outcome: No answer\n*Meera* · Status: Completed\n_7 more on the page_')
    expect(blocks.at(-1)).toMatchObject({ type: 'actions', elements: [{ type: 'button', url: base.url }] })
  })

  it("keeps Slack's markup and anything like a credential out", () => {
    const { blocks } = slackMessage({ ...base, details: [{ text: 'a < b & <!channel> Bearer abcdef123456' }] })
    const all = texts(blocks)
    expect(all).toContain('a &lt; b &amp; &lt;!channel&gt;')
    expect(all).not.toContain('abcdef123456')
  })

  it("stays inside Slack's limits on a very long page, and says so", () => {
    const rows = Array.from({ length: 30 }, (_, i) => [`Row ${i}`, 'x'.repeat(1900)])
    const { blocks } = slackMessage({ ...base, title: 't'.repeat(400), details: Array.from({ length: 40 }, () => ({ heading: 'Part', columns: ['A', 'B'], rows, facts: Array.from({ length: 25 }, (_, i) => [`f${i}`, 'y'.repeat(2500)] as [string, string]) })) })
    expect(blocks.length).toBeLessThanOrEqual(50)
    for (const b of blocks as any[]) {
      if (b.type === 'header') expect(b.text.text.length).toBeLessThanOrEqual(150)
      if (b.text?.type === 'mrkdwn') expect(b.text.text.length).toBeLessThanOrEqual(3000)
      if (b.fields) expect(b.fields.length).toBeLessThanOrEqual(10)
      for (const f of b.fields ?? []) expect(f.text.length).toBeLessThanOrEqual(2000)
    }
    expect(texts(blocks)).toContain('shortened, the page has more')
  })
})
