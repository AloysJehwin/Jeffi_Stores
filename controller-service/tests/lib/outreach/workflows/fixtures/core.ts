import type { WorkflowEvent, WorkflowEventKind } from '@controller/lib/outreach/workflows/types'
import type { Happy, NodeFixture } from '../node-fixtures'

// Fixtures of this family's new service nodes, one per manifest key. A function: node-fixtures.ts calls it after its helpers exist.
// The data nodes run the list.* code, so their fixtures are those of the list nodes under the new keys.

const GOOGLE_CONN = '66666666-6666-4666-8666-666666666666'

const ev = (kind: WorkflowEventKind, data: Record<string, unknown> = {}): WorkflowEvent => ({ kind, subjectType: 'contact', subjectId: 'c1', data })
const out = (port: string): Happy => ({ kind: 'next', port })
const portOut = (...ports: string[]) => ports.map(p => `port:${p}`)

/** A Google node with no connection in the stubbed pool takes its failure exit. */
const googleFails = (config: Record<string, unknown>, port = 'failed'): NodeFixture => ({
  config: { connectionId: GOOGLE_CONN, ...config },
  happy: out(port),
  e2e: { outcomes: portOut(port), status: ['completed'] },
})

export const CORE_FIXTURES = (): Record<string, NodeFixture> => ({
  // If and Switch keep their keys with new fields: these replace the entries node-fixtures.ts has for the saved shape (a value and
  // its operator, or a value and its cases), which now needs `mode`, so the fixture config validates. Those shapes still run.
  'logic.if': { config: { conditions: [{ left: 'a', op: 'equals', right: 'a' }], combinator: 'and' }, happy: out('true'), e2e: { outcomes: portOut('true'), status: ['completed'] } },
  'logic.switch': {
    config: { mode: 'rules', rules: [{ name: 'first', combinator: 'and', conditions: [{ left: 'b', op: 'equals', right: 'b' }] }] },
    happy: out('first'),
    e2e: { outcomes: portOut('first'), status: ['completed'] },
  },

  'flow.wait': {
    config: { resume: 'events', events: ['whatsapp.reply', 'webhook'], timeoutMinutes: 30 },
    happy: { kind: 'wait' },
    resume: { event: ev('whatsapp.reply', { text: 'hi' }), port: 'out' },
    stray: ev('call.ended', { callId: 'x' }),
    e2e: { outcomes: [], status: ['waiting'], after: { event: ev('webhook', { x: 1 }), outcomes: portOut('out'), status: ['completed'] } },
  },
  'flow.noop': { config: {}, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },

  'data.filter': {
    config: { items: '[{"total":900},{"total":200}]', conditions: [{ field: 'total', op: 'gt', value: '500' }] },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },
  'data.sort': { config: { items: '[{"n":2},{"n":1}]', field: 'n' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'data.limit': { config: { items: '[1,2,3]', count: 2 }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'data.remove_duplicates': {
    config: { operation: 'items', items: '[{"a":1},{"a":1},{"a":2}]', fields: ['a'] },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },
  'data.split_out': {
    config: { source: '{"lines":[{"sku":"a"},{"sku":"b"}]}', field: 'lines' },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },
  'data.aggregate': {
    config: { items: '[{"k":"x","v":2},{"k":"x","v":3}]', field: 'v', groupBy: 'k' },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },
  'data.merge_lists': {
    config: { a: '[{"id":1,"x":"a"}]', b: '[{"id":1,"y":"b"}]', mode: 'inner', keyA: 'id' },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },
  'data.compare': {
    config: { before: '[{"id":1,"v":1}]', after: '[{"id":1,"v":2},{"id":2,"v":1}]', key: 'id' },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },

  // Google nodes need a connection from the pool; the stubbed boundaries have none, so every action takes its failure exit.
  'google.gmail': googleFails({ resource: 'message', operation: 'send', to: 'a@example.com', subject: 'Hi', body: 'Hello' }),
  'google.calendar': googleFails({ resource: 'event', operation: 'create', title: 'Demo', start: '2027-01-05T10:00', durationMinutes: 30 }),
  'google.sheets': googleFails({ operation: 'append_row', spreadsheetId: '1AbCdEfGhIjKlMnOpQrStUv', sheet: 'Leads', values: { name: 'Asha', phone: '9876543210' } }, 'error'),
})
