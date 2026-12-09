import type { Happy, NodeFixture } from '../node-fixtures'

// Fixtures of this family's new service nodes, one per manifest key. A function: node-fixtures.ts calls it after its helpers exist.
// A fixture runs the node's first operation; the waiting operations (send and wait, wait for reply) park on op-level `waits`,
// which the node-level waiting tests of conformance.test.ts do not read.

const out = (port: string): Happy => ({ kind: 'next', port })
const portOut = (...ports: string[]) => ports.map(p => `port:${p}`)

export const MESSAGING_FIXTURES = (): Record<string, NodeFixture> => ({
  whatsapp: {
    config: { operation: 'send_message', messageType: 'text', text: 'Hello from the workflow' },
    happy: out('out'),
    e2e: {
      outcomes: portOut('out'),
      status: ['completed'],
      check: async ({ q, contactId, runId }) => {
        const r = await q(`SELECT body, status, workflow_run_id::text AS run FROM outreach_messages WHERE contact_id = $1 AND direction = 'out'`, [contactId])
        if (r.rows.length !== 1 || r.rows[0].body !== 'Hello from the workflow') throw new Error(`expected one captured text, got ${JSON.stringify(r.rows)}`)
        if (r.rows[0].status !== 'captured') throw new Error(`a test run must capture, not send: status ${r.rows[0].status}`)
        if (r.rows[0].run !== runId) throw new Error('the message is not tied to the run')
      },
    },
  },
  sms: {
    config: { operation: 'send', template: 'order/shipped' },
    happy: out('out'),
    // SMS templates are the store's: for a lead the tool refuses, and that is the error exit.
    e2e: { outcomes: portOut('out', 'error'), status: ['completed'] },
  },
  send_email: {
    config: { operation: 'send', to: 'owner@example.com', subject: 'Hello', body: 'A short note.' },
    happy: out('out'),
    e2e: { outcomes: portOut('out', 'error'), status: ['completed'] },
  },
  slack: {
    config: { operation: 'send_message', webhook: 'https://hooks.slack.com/services/T000/B000/XXXXXXXX', text: 'New lead' },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },
  telegram: {
    config: { operation: 'send_message', botToken: '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi', chatId: '-1001234567890', text: 'New lead' },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },
  discord: {
    config: { operation: 'send_message', webhook: 'https://discord.com/api/webhooks/123456/token-abc', text: 'New lead' },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },
  ms_teams: {
    config: { operation: 'send_message', webhook: 'https://example.webhook.office.com/webhookb2/abc', title: 'Lead', text: 'New lead' },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },
})
