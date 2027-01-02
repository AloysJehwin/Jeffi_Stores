import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { Kpi, Table } from '@/components/admin/kit/core'
import { Card, Field, Fields } from '@/components/admin/kit/layout'
import { CompactStat, MiniStat } from '@/components/admin/kit/stats'
import { readPage } from '@controller/components/slack/page-details'

afterEach(cleanup)
const read = (ui: React.ReactNode) => readPage(render(<main>{ui}</main>).container)

describe('what a page shows, for Slack', () => {
  it("reads the kit's figures, fields and tables under their headings", () => {
    const rows = Array.from({ length: 24 }, (_, i) => ({ id: String(i), name: `Row ${i}`, status: 'Done' }))
    const cols = [
      { key: 'name', label: 'Name', render: (r: any) => <a href="/x">{r.name}</a> },
      { key: 'status', label: 'Status', render: (r: any) => r.status },
      { key: 'open', label: '', render: () => <button type="button">Open</button> },
    ]
    const out = read(
      <>
        <h1>Page</h1>
        <Kpi label="Stores" value="12" />
        <MiniStat label="Paying" value="3" />
        <CompactStat label="Trials" value="9" />
        <Card title="Billing">
          <Fields>
            <Field label="Plan" value="Grow" />
            <Field label="Coupon" value={null} />
          </Fields>
        </Card>
        <Card title="Runs">
          <Table rows={rows} cols={cols} rowKey={(r: any) => r.id} pageSize={50} />
        </Card>
      </>
    )
    expect(out[0]).toEqual({ facts: [['Stores', '12'], ['Paying', '3'], ['Trials', '9']] })
    expect(out[1]).toEqual({ heading: 'Billing', facts: [['Plan', 'Grow']] })
    expect(out[2]).toMatchObject({ heading: 'Runs', columns: ['Name', 'Status'], more: 4 })
    expect(out[2].rows).toHaveLength(20)
    expect(out[2].rows![0]).toEqual(['Row 0', 'Done'])
  })

  it('leaves out forms, dialogs, and what is marked to stay', () => {
    const out = read(
      <>
        <form><h2>Key</h2><dl><dt>Secret</dt><dd>abc</dd></dl></form>
        <div role="dialog"><h2>Ask</h2><p role="alert">Sure?</p></div>
        <div data-share-skip=""><dl><dt>Token</dt><dd>xyz</dd></dl></div>
        <h2>Error</h2>
        <p role="alert">The number is <b>not</b> valid.</p>
        <h2>Nothing here</h2>
      </>
    )
    expect(out).toEqual([{ heading: 'Error', text: 'The number is not valid.' }])
  })
})
