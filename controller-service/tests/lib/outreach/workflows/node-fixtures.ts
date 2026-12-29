import { generateKeyPairSync } from 'node:crypto'
import type { WorkflowEvent, WorkflowEventKind } from '@controller/lib/outreach/workflows/types'
import { AI_VOICE_FIXTURES } from './fixtures/ai-voice'
import { APPS_FIXTURES } from './fixtures/apps'
import { CORE_FIXTURES } from './fixtures/core'
import { MESSAGING_FIXTURES } from './fixtures/messaging'

// One fixture per NODE_MANIFEST type: the minimal valid config, what the node does on healthy boundaries, and (for waiting
// nodes) the events that resume it. conformance.test.ts (mocked boundaries) and integration-tests/api-db/workflow-nodes-e2e
// .test.ts (real DB) both read this table, and both fail with a message naming the type when a new node has no entry.
// Adding a node type: add its entry here, nothing else.

export const IDS = {
  agent: '11111111-1111-4111-8111-111111111111',
  agent2: '22222222-2222-4222-8222-222222222222',
  list: '33333333-3333-4333-8333-333333333333',
  workflow: '44444444-4444-4444-8444-444444444444',
}

export const ev = (kind: WorkflowEventKind, data: Record<string, unknown> = {}): WorkflowEvent => ({ kind, subjectType: 'contact', subjectId: 'c1', data })

/** How the healthy boundaries answer for this node (conformance only). */
export interface Env {
  /** What the AI gateway says. */
  ai?: string
  /** Data the tool runner returns with ok: true. */
  toolData?: Record<string, unknown>
}

export type Happy = { kind: 'next'; port: string } | { kind: 'wait' } | { kind: 'delay' } | { kind: 'end' } | { kind: 'fail' }

export interface E2eCheck {
  q: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>
  contactId: string
  runId: string
  workflowId: string
  phone: string
}

export interface NodeE2e {
  /** Why this node has no DB end-to-end run (it must still be listed). */
  skip?: string
  /** @deprecated no workflow has an audience; kept so the DB e2e still compiles until it drops the field. */
  audience?: 'lead' | 'shopper'
  /** The node runs real agents: the test creates them and swaps IDS.agent / IDS.agent2 for their ids. */
  agents?: boolean
  /** Extra fields on the submitted row (trigger data). */
  row?: Record<string, unknown>
  /** The contact before the run: consent and an open 24-hour window by default. */
  contact?: { consent?: boolean; window?: boolean }
  /** What the AI gateway says. */
  ai?: string
  /** Allowed run outcomes when the run completes ('port:<exit>' for the end node of that exit, else the node's own outcome). */
  outcomes: string[]
  /** Allowed run statuses after the first advance. */
  status: ('completed' | 'waiting' | 'failed')[]
  /** For a run left waiting: an event (or the timeout) and the outcomes after it. A string '$node.<path>' in the event data is read from the waiting node's output; '$run' is the run's id. */
  after?: { event: WorkflowEvent | 'timeout'; outcomes: string[]; status: ('completed' | 'waiting' | 'failed')[] }
  /** Side effects in the DB. */
  check?: (c: E2eCheck) => Promise<void>
}

export interface NodeFixture {
  /** Minimal valid config. */
  config: Record<string, unknown>
  /** What execute() returns with this config on healthy boundaries. */
  happy: Happy
  /** A node with no exits: it ends or fails the run itself. */
  terminal?: boolean
  env?: Env
  /** The node's own output on the run when it is resumed (what execute() saved). */
  prior?: Record<string, unknown>
  /** Boundary answers under which a node that only sometimes waits does wait (showcase.publish). */
  waitingEnv?: Env
  /** Event that resumes it, and the exit it takes. */
  resume?: { event: WorkflowEvent; port: string }
  /** An event the node must not be moved by (keeps waiting) or must route safely. */
  stray?: WorkflowEvent
  trigger?: Record<string, unknown>
  e2e: NodeE2e
}

const out = (port: string): Happy => ({ kind: 'next', port })
const portOut = (...ports: string[]) => ports.map(p => `port:${p}`)

const GOOGLE_CONN = '66666666-6666-4666-8666-666666666666'

const SERVICE_ACCOUNT_JSON = JSON.stringify({
  client_email: 'jeffi-test@example.iam.gserviceaccount.com',
  private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
})

export const NODE_FIXTURES: Record<string, NodeFixture> = {
  'trigger.manual': { config: { inputs: [{ name: 'phone', type: 'phone', required: true }] }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'trigger.list': { config: { listId: IDS.list }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'trigger.event': {
    config: { event: 'order.delivered' },
    happy: out('out'),
    trigger: { order: 'JS-1' },
    e2e: { row: { order: 'JS-E2E-1' }, outcomes: portOut('out'), status: ['completed'] },
  },
  'trigger.webhook': { config: {}, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'trigger.workflow': { config: { inputs: [{ name: 'order', type: 'text' }] }, happy: out('out'), trigger: { order: 'JS-1' }, e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'trigger.error': { config: {}, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'trigger.schedule': { config: { mode: 'daily', time: '09:00' }, happy: out('out'), trigger: { scheduledFor: '2026-12-05T03:30:00.000Z', firedAt: '2026-12-05T03:30:05.000Z', timezone: 'Asia/Kolkata' }, e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'trigger.call': { config: {}, happy: out('out'), trigger: { callId: '55555555-5555-4555-8555-555555555555', from: '+919800000001', to: '', provider: 'exotel', contact: { id: 'c1', known: true }, lastCall: null }, e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'trigger.message': { config: { match: 'contains', pattern: 'hello' }, happy: out('out'), trigger: { text: 'hello there', messageId: 'wamid.1', hasMedia: false, buttonId: null }, e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'wait.webhook': {
    config: { timeoutMinutes: 30 },
    happy: { kind: 'wait' },
    resume: { event: ev('webhook', { token: 't', body: { ok: true }, headers: {} }), port: 'out' },
    stray: ev('call.ended', { callId: 'x' }),
    e2e: { outcomes: [], status: ['waiting'], after: { event: ev('webhook', { token: '$node.token', body: { ok: true }, headers: {} }), outcomes: portOut('out'), status: ['completed'] } },
  },
  'webhook.respond': { config: { status: 200, body: '{"ok":true}' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },

  'whatsapp.template': {
    config: { template: 'details_needed' },
    happy: out('ok'),
    e2e: {
      outcomes: portOut('ok', 'error'),
      status: ['completed'],
      check: async ({ q, contactId }) => {
        // Sent (captured) or refused by the tool; never two messages.
        const n = (await q(`SELECT count(*)::int AS n FROM outreach_messages WHERE contact_id = $1 AND direction = 'out'`, [contactId])).rows[0].n
        if (n > 1) throw new Error(`whatsapp.template sent ${n} messages`)
      },
    },
  },
  'whatsapp.text': {
    config: { text: 'Hello from the workflow' },
    happy: out('ok'),
    e2e: {
      outcomes: portOut('ok'),
      status: ['completed'],
      check: async ({ q, contactId, runId }) => {
        const r = await q(`SELECT body, status, workflow_run_id::text AS run FROM outreach_messages WHERE contact_id = $1 AND direction = 'out'`, [contactId])
        if (r.rows.length !== 1 || r.rows[0].body !== 'Hello from the workflow') throw new Error(`expected one captured text, got ${JSON.stringify(r.rows)}`)
        if (r.rows[0].status !== 'captured') throw new Error(`a test run must capture, not send: status ${r.rows[0].status}`)
        if (r.rows[0].run !== runId) throw new Error('the message is not tied to the run')
      },
    },
  },
  'sms.template': {
    config: { template: 'order/shipped' },
    happy: out('ok'),
    // SMS templates are the store's: for a lead the tool refuses, and that is the error exit.
    e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] },
  },
  'link.send': {
    config: { link: 'preview' },
    happy: out('ok'),
    // A new lead has no preview yet: the tool refuses (no_draft) and the node takes its error exit.
    e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] },
  },

  'call.place': {
    config: { to: '{{input.phone}}', skillId: IDS.agent },
    happy: { kind: 'wait' },
    prior: { callId: 'call1', jobId: 'job1' },
    resume: { event: ev('call.ended', { callId: 'call1', answered: true }), port: 'answered' },
    // Outside the calling window the dialler reschedules (the run waits, blocked); inside it the call is placed (voice client mocked) and it waits for the end.
    e2e: { agents: true, outcomes: portOut('failed', 'no_answer'), status: ['waiting', 'completed'] },
  },

  'call.answer': {
    config: { callId: '55555555-5555-4555-8555-555555555555', skillId: IDS.agent },
    happy: { kind: 'wait' },
    prior: { callId: '55555555-5555-4555-8555-555555555555', jobId: 'job1' },
    resume: { event: ev('call.ended', { callId: '55555555-5555-4555-8555-555555555555', answered: true }), port: 'answered' },
    // No inbound call row under that id in the test DB: the node leaves by failed (no_inbound_call) and dials nothing.
    e2e: { agents: true, outcomes: portOut('failed'), status: ['completed'] },
  },

  'call.callback': {
    config: { minutes: 15 },
    happy: { kind: 'delay' },
    e2e: { outcomes: [], status: ['waiting'], after: { event: 'timeout', outcomes: portOut('out'), status: ['completed'] } },
  },
  'call.last': {
    config: { days: 30 },
    happy: out('none'),
    // A fresh contact has had no call.
    e2e: { outcomes: portOut('none'), status: ['completed'] },
  },
  'wait.call_event': {
    config: { name: 'change_requested', timeoutMinutes: 30 },
    happy: { kind: 'wait' },
    resume: { event: ev('call.event', { callId: 'call1', runId: 'run-1', name: 'change_requested', data: { changes: 'A blue header' } }), port: 'event' },
    stray: ev('call.event', { callId: 'call1', runId: 'run-1', name: 'something_else' }),
    e2e: {
      outcomes: [],
      status: ['waiting'],
      after: { event: ev('call.event', { runId: '$run', name: 'change_requested', data: { changes: 'A blue header' } }), outcomes: portOut('event'), status: ['completed'] },
    },
  },

  'wait.reply': {
    config: { timeoutMinutes: 30 },
    happy: { kind: 'wait' },
    resume: { event: ev('whatsapp.reply', { text: 'hi', messageId: 'm1' }), port: 'reply' },
    e2e: { outcomes: [], status: ['waiting'], after: { event: ev('whatsapp.reply', { text: 'hi' }), outcomes: portOut('reply'), status: ['completed'] } },
  },
  'wait.event': {
    config: { event: 'webhook', timeoutMinutes: 30 },
    happy: { kind: 'wait' },
    resume: { event: ev('webhook', { x: 1 }), port: 'event' },
    e2e: { outcomes: [], status: ['waiting'], after: { event: ev('webhook', { x: 1 }), outcomes: portOut('event'), status: ['completed'] } },
  },
  delay: {
    config: { minutes: 5 },
    happy: { kind: 'delay' },
    e2e: { outcomes: [], status: ['waiting'], after: { event: 'timeout', outcomes: portOut('out'), status: ['completed'] } },
  },

  'logic.if': { config: { value: 'a', op: 'equals', compare: 'a' }, happy: out('true'), e2e: { outcomes: portOut('true'), status: ['completed'] } },
  'logic.switch': { config: { value: 'b', cases: ['a', 'b'] }, happy: out('b'), e2e: { outcomes: portOut('b'), status: ['completed'] } },
  set: { config: { values: { x: '1' } }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'workflow.return': { config: { fields: { channel: 'whatsapp' } }, happy: { kind: 'end' }, terminal: true, e2e: { outcomes: ['returned'], status: ['completed'] } },
  end: { config: { outcome: 'done' }, happy: { kind: 'end' }, terminal: true, e2e: { outcomes: ['done'], status: ['completed'] } },

  'ai.agent': {
    config: { skillId: IDS.agent },
    happy: { kind: 'wait' },
    prior: { jobId: 'job1' },
    resume: { event: ev('agent.finished', { jobId: 'job1', status: 'completed', outcome: 'sold' }), port: 'done' },
    e2e: { agents: true, outcomes: [], status: ['waiting'], after: { event: ev('agent.finished', { jobId: '$node.jobId', status: 'completed', outcome: 'sold' }), outcomes: portOut('done'), status: ['completed'] } },
  },
  'ai.classify': {
    config: { text: 'I want to buy it', labels: ['interested', 'later'] },
    happy: out('interested'),
    env: { ai: 'interested' },
    e2e: { ai: 'interested', outcomes: portOut('interested'), status: ['completed'] },
  },
  'ai.respond': {
    config: { instruction: 'Say hello' },
    happy: out('ok'),
    env: { ai: 'Hello, how can we help?' },
    e2e: {
      ai: 'Hello, how can we help?',
      outcomes: portOut('ok'),
      status: ['completed'],
      check: async ({ q, contactId }) => {
        const r = await q(`SELECT body FROM outreach_messages WHERE contact_id = $1 AND direction = 'out'`, [contactId])
        if (r.rows.length !== 1 || r.rows[0].body !== 'Hello, how can we help?') throw new Error(`expected the AI text captured once, got ${JSON.stringify(r.rows)}`)
      },
    },
  },

  'flow.subworkflow': {
    config: { workflowId: IDS.workflow },
    happy: { kind: 'wait' },
    prior: { runId: 'child' },
    resume: { event: ev('workflow.finished', { runId: 'child', status: 'completed', outcome: 'done' }), port: 'completed' },
    e2e: { skip: 'needs a second published workflow; the dedicated flow.subworkflow tests in workflow-nodes-e2e build one', outcomes: [], status: [] },
  },
  'flow.split': { config: { percent: 100 }, happy: out('a'), e2e: { outcomes: portOut('a'), status: ['completed'] } },
  'flow.wait_until': {
    config: { mode: 'time_of_day', time: '10:00' },
    happy: { kind: 'delay' },
    e2e: { outcomes: [], status: ['waiting'], after: { event: 'timeout', outcomes: portOut('out'), status: ['completed'] } },
  },
  'flow.stop': { config: { reason: 'Stopped on purpose' }, happy: { kind: 'fail' }, terminal: true, e2e: { outcomes: [], status: ['failed'] } },
  'flow.loop': { config: { items: '["a","b"]' }, happy: out('item'), e2e: { outcomes: portOut('item'), status: ['completed'] } },
  'flow.for_each_run': {
    config: { items: '["a","b"]', workflowId: IDS.workflow, wait: true },
    happy: { kind: 'wait' },
    e2e: { skip: 'needs a second published workflow; the dedicated flow.for_each_run tests in workflow-nodes-e2e build one', outcomes: [], status: [] },
  },
  'list.filter': {
    config: { items: '[{"total":900},{"total":200}]', conditions: [{ field: 'total', op: 'gt', value: '500' }] },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },
  'list.sort': { config: { items: '[{"n":2},{"n":1}]', field: 'n' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'list.limit': { config: { items: '[1,2,3]', count: 2 }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'list.dedupe': { config: { items: '[{"a":1},{"a":1},{"a":2}]', fields: ['a'] }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'list.aggregate': { config: { items: '[{"k":"x","v":2},{"k":"x","v":3}]', field: 'v', groupBy: 'k' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'list.split_out': { config: { source: '{"lines":[{"sku":"a"},{"sku":"b"}]}', field: 'lines' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'list.merge': { config: { a: '[{"id":1,"x":"a"}]', b: '[{"id":1,"y":"b"}]', mode: 'inner', keyA: 'id' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'list.compare': { config: { before: '[{"id":1,"v":1}]', after: '[{"id":1,"v":2},{"id":2,"v":1}]', key: 'id' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'list.find': {
    config: { items: '[{"name":"a"},{"name":"b"}]', conditions: [{ field: 'name', op: 'equals', value: 'b' }] },
    happy: out('found'),
    e2e: { outcomes: portOut('found'), status: ['completed'] },
  },
  // The engine forks and joins these itself (engine/drive.ts); alone they are only the fallback the executors give.
  'flow.parallel': { config: { branches: ['a', 'b'] }, happy: out('a'), e2e: { skip: 'a fork needs a merge to publish; engine-resilience and api-db/workflow-branches run it', outcomes: [], status: [] } },
  'flow.merge': { config: { mode: 'all' }, happy: out('out'), e2e: { skip: 'a merge needs a fork before it; engine-resilience and api-db/workflow-branches run it', outcomes: [], status: [] } },

  'data.lookup': {
    config: { kind: 'contact' },
    happy: out('found'),
    e2e: { outcomes: portOut('found'), status: ['completed'] },
  },
  'data.transform': { config: { values: { a: '1', b: 'two' } }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'data.date': { config: { op: 'add', amount: 1, unit: 'days' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'list.add': {
    config: { listId: IDS.list },
    happy: out('ok'),
    // The list does not exist on the test DB: the node refuses with list_not_found.
    e2e: { outcomes: portOut('error'), status: ['completed'] },
  },
  'contact.tag': {
    config: { tags: ['vip'] },
    happy: out('ok'),
    e2e: {
      outcomes: portOut('ok'),
      status: ['completed'],
      check: async ({ q, contactId }) => {
        const r = await q(`SELECT extra->'tags' AS tags FROM outreach_contacts WHERE id = $1`, [contactId])
        if (JSON.stringify(r.rows[0].tags) !== JSON.stringify(['vip'])) throw new Error(`tags are ${JSON.stringify(r.rows[0].tags)}`)
      },
    },
  },
  'contact.note': {
    config: { text: 'Called back, wants a demo' },
    happy: out('ok'),
    e2e: {
      outcomes: portOut('ok'),
      status: ['completed'],
      check: async ({ q, contactId }) => {
        const r = await q(`SELECT extra->'notes' AS notes FROM outreach_contacts WHERE id = $1`, [contactId])
        if (!JSON.stringify(r.rows[0].notes).includes('wants a demo')) throw new Error(`notes are ${JSON.stringify(r.rows[0].notes)}`)
      },
    },
  },

  'agent.router': {
    config: { agents: [IDS.agent, IDS.agent2], text: 'I need a refund' },
    happy: out(IDS.agent),
    env: { ai: `{"agent":"${IDS.agent}","reason":"billing"}` },
    e2e: { agents: true, ai: `{"agent":"${IDS.agent}","reason":"billing"}`, outcomes: portOut(IDS.agent), status: ['completed'] },
  },
  'agent.team': {
    config: { agents: [IDS.agent] },
    happy: { kind: 'wait' },
    prior: { results: [{ skillId: IDS.agent, agent: IDS.agent, jobId: 'job1', status: 'running', outcome: null }] },
    resume: { event: ev('agent.finished', { jobId: 'job1', status: 'completed', outcome: 'ok' }), port: 'done' },
    stray: ev('agent.finished', { jobId: 'not-mine', status: 'completed' }),
    e2e: { agents: true, outcomes: [], status: ['waiting'], after: { event: ev('agent.finished', { jobId: '$node.results.0.jobId', status: 'completed', outcome: 'ok' }), outcomes: portOut('done'), status: ['completed'] } },
  },

  'ai.extract': {
    config: { text: 'Order A1 for Pune', fields: ['city'] },
    happy: out('ok'),
    env: { ai: '{"city":"Pune"}' },
    e2e: { ai: '{"city":"Pune"}', outcomes: portOut('ok'), status: ['completed'] },
  },
  'ai.summarize': { config: { text: 'A long customer message about a late delivery.' }, happy: out('ok'), env: { ai: 'Late delivery.' }, e2e: { ai: 'Late delivery.', outcomes: portOut('ok'), status: ['completed'] } },
  'ai.translate': { config: { text: 'Hello', language: 'Hindi' }, happy: out('ok'), env: { ai: 'नमस्ते' }, e2e: { ai: 'नमस्ते', outcomes: portOut('ok'), status: ['completed'] } },
  'ai.sentiment': { config: { text: 'Great service' }, happy: out('positive'), env: { ai: 'positive' }, e2e: { ai: 'positive', outcomes: portOut('positive'), status: ['completed'] } },
  'ai.generate': { config: { prompt: 'Thank them for ordering' }, happy: out('ok'), env: { ai: 'Thank you for ordering!' }, e2e: { ai: 'Thank you for ordering!', outcomes: portOut('ok'), status: ['completed'] } },
  // WP4.4: AI depth. With no tools the agent answers straight from the gateway; the tool loop has its own unit tests.
  'ai.tool_agent': {
    config: { instruction: 'You are the support agent of a store.', message: 'Where is my order?' },
    happy: out('done'),
    env: { ai: 'It ships tomorrow.' },
    e2e: { ai: 'It ships tomorrow.', outcomes: portOut('done'), status: ['completed'] },
  },
  'memory.read': { config: { key: 'support' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'memory.write': { config: { text: 'Where is my order JS-1?', key: 'support' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },

  'whatsapp.media': {
    config: { mediaKind: 'image', url: 'https://cdn.example.com/menu.jpg', caption: 'Our menu' },
    happy: out('ok'),
    e2e: {
      outcomes: portOut('ok'),
      status: ['completed'],
      check: async ({ q, contactId }) => {
        const r = await q(`SELECT body, status FROM outreach_messages WHERE contact_id = $1 AND direction = 'out'`, [contactId])
        if (r.rows.length !== 1 || r.rows[0].body !== 'Our menu') throw new Error(`expected one captured image, got ${JSON.stringify(r.rows)}`)
      },
    },
  },
  'whatsapp.buttons': {
    config: { body: 'Happy with it?', buttons: ['Yes', 'No'], timeoutMinutes: 30 },
    happy: { kind: 'wait' },
    prior: { buttons: ['Yes', 'No'] },
    resume: { event: ev('whatsapp.reply', { text: 'Yes' }), port: 'Yes' },
    stray: ev('whatsapp.reply', { text: 'banana' }),
    e2e: { outcomes: [], status: ['waiting'], after: { event: ev('whatsapp.reply', { text: 'No' }), outcomes: portOut('No'), status: ['completed'] } },
  },
  'email.send': {
    config: { to: 'owner@example.com', subject: 'Hello', body: 'A short note.' },
    happy: out('ok'),
    e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] },
  },
  'email.outreach': {
    config: { to: 'info@sharma-sweets.com', name: 'Sharma Sweets', country: 'US', foundOn: 'openstreetmap.org', subject: 'A store for you', body: 'Hello', followUp1: 'Hello again' },
    happy: { kind: 'wait' },
    prior: { key: 'mail-1', address: 'info@sharma-sweets.com', test: false, state: 'draft' },
    resume: { event: ev('custom', { name: 'mail.outreach', key: 'mail-1' }), port: 'replied' },
    // A test writes to test addresses only, and there are none; outreach-mail-steps.test.ts goes on from there.
    e2e: { outcomes: portOut('failed'), status: ['completed'] },
  },
  'message.send': {
    config: { order: 'email', email: 'Owner@Example.com', subject: 'Hello', text: 'A short note.' },
    happy: out('ok'),
    e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] },
  },
  'data.validate': {
    config: { phone: '98765 43210', email: 'Owner@Example.com', required: { name: 'Asha' } },
    happy: out('valid'),
    e2e: { outcomes: portOut('valid'), status: ['completed'] },
  },
  'notify.staff': {
    config: { title: 'Look at this run', message: 'Details', severity: 'warning' },
    happy: out('ok'),
    e2e: {
      outcomes: portOut('ok'),
      status: ['completed'],
      check: async ({ q, runId }) => {
        // createAdminNotification swallows its own errors, so the row is the only proof the bell got it.
        const r = await q(`SELECT severity, link FROM admin_notifications WHERE entity_type = 'workflow_run' AND entity_id LIKE $1`, [`${runId}:%`])
        if (r.rows.length !== 1 || r.rows[0].severity !== 'warning') throw new Error(`expected one warning notification, got ${JSON.stringify(r.rows)}`)
      },
    },
  },
  'human.approval': {
    config: { title: 'Refund 500', timeoutMinutes: 60 },
    happy: { kind: 'wait' },
    prior: { status: 'pending', approvalsNeeded: 1, approvals: [] },
    resume: { event: ev('approval.decided', { decision: 'approve', by: 'staff1' }), port: 'approved' },
    stray: ev('approval.decided', { decision: 'maybe', by: 'staff1' }),
    e2e: { outcomes: [], status: ['waiting'], after: { event: ev('approval.decided', { runId: '$run', nodeId: 'n', decision: 'approve', by: 'staff1' }), outcomes: portOut('approved'), status: ['completed'] } },
  },

  'store.order': {
    config: { order: 'JS-1' },
    happy: out('found'),
    // The order does not exist for this phone on the test DB: not_found is the safe, real answer.
    e2e: { outcomes: portOut('not_found'), status: ['completed'] },
  },

  'showcase.build': {
    config: {},
    happy: { kind: 'wait' },
    resume: { event: ev('site.ready', { siteId: 's1' }), port: 'ready' },
    e2e: { skip: 'starts a real site build; covered by outreach-build.test and node-logic.test', outcomes: [], status: [] },
  },
  'showcase.facts': {
    config: {},
    happy: out('ok'),
    e2e: { skip: 'starts a real site draft; covered by build-steps.test and node-logic.test', outcomes: [], status: [] },
  },
  'showcase.copy': {
    config: {},
    happy: out('ok'),
    e2e: { skip: 'writes a real site; covered by build-steps.test and node-logic.test', outcomes: [], status: [] },
  },
  'showcase.pictures': {
    config: {},
    happy: out('ok'),
    e2e: { skip: 'searches and generates real pictures; covered by build-steps.test and node-logic.test', outcomes: [], status: [] },
  },
  'showcase.compose': {
    config: {},
    happy: { kind: 'wait' },
    resume: { event: ev('site.ready', { siteId: 's1' }), port: 'ok' },
    e2e: { skip: 'starts a real site build; covered by outreach-build.test and node-logic.test', outcomes: [], status: [] },
  },
  'showcase.qa': {
    config: {},
    happy: out('ok'),
    e2e: { skip: 'checks and fixes a real page; covered by build-steps.test and node-logic.test', outcomes: [], status: [] },
  },
  'showcase.publish': {
    config: {},
    happy: out('ok'),
    waitingEnv: { toolData: { publishQueued: true } },
    resume: { event: ev('site.published', { siteId: 's1' }), port: 'ok' },
    e2e: { skip: 'publishes a real site; covered by outreach-build.test', outcomes: [], status: [] },
  },

  'showcase.preview': {
    config: {},
    happy: out('ok'),
    e2e: { skip: 'starts a real site draft and mints a preview link; covered by outreach-build.test', outcomes: [], status: [] },
  },
  'showcase.change': {
    config: { instruction: 'Make the header blue' },
    happy: out('done'),
    e2e: { skip: 'edits a real site through the build AI; covered by outreach-build.test', outcomes: [], status: [] },
  },

  'contact.update': {
    config: { fields: { city: 'Pune' } },
    happy: out('ok'),
    e2e: {
      outcomes: portOut('ok'),
      status: ['completed'],
      check: async ({ q, contactId }) => {
        const r = await q(`SELECT city FROM outreach_contacts WHERE id = $1`, [contactId])
        if (r.rows[0].city !== 'Pune') throw new Error(`city is ${r.rows[0].city}`)
      },
    },
  },
  'contact.handoff': {
    config: { reason: 'Wants a person' },
    happy: out('out'),
    e2e: {
      outcomes: portOut('out'),
      status: ['completed'],
      check: async ({ q, contactId }) => {
        const r = await q(`SELECT handoff_at FROM outreach_contacts WHERE id = $1`, [contactId])
        if (!r.rows[0].handoff_at) throw new Error('the contact was not flagged for a person')
      },
    },
  },
  'contact.optout': {
    config: {},
    happy: { kind: 'end' },
    terminal: true,
    e2e: {
      outcomes: ['opted_out'],
      status: ['completed'],
      check: async ({ q, contactId }) => {
        const r = await q(`SELECT opted_out_at, status FROM outreach_contacts WHERE id = $1`, [contactId])
        if (!r.rows[0].opted_out_at && r.rows[0].status !== 'opted_out') throw new Error('the contact was not opted out')
      },
    },
  },
  tool: {
    config: { tool: 'readMessages', args: { limit: 3 } },
    happy: out('ok'),
    e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] },
  },
  'http.request': {
    config: { url: 'https://hooks.example.com/run', method: 'POST', body: { source: 'jeffi' } },
    happy: out('ok'),
    e2e: { outcomes: portOut('ok'), status: ['completed'] },
  },
  'slack.message': {
    config: { webhook: 'https://hooks.slack.com/services/T000/B000/XXXXXXXX', text: 'New lead' },
    happy: out('ok'),
    e2e: { outcomes: portOut('ok'), status: ['completed'] },
  },
  'discord.message': {
    config: { webhook: 'https://discord.com/api/webhooks/123456/token-abc', text: 'New lead' },
    happy: out('ok'),
    e2e: { outcomes: portOut('ok'), status: ['completed'] },
  },
  'teams.message': {
    config: { webhook: 'https://example.webhook.office.com/webhookb2/abc', title: 'Lead', text: 'New lead' },
    happy: out('ok'),
    e2e: { outcomes: portOut('ok'), status: ['completed'] },
  },
  'telegram.message': {
    config: { botToken: '123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi', chatId: '-1001234567890', text: 'New lead' },
    happy: out('ok'),
    e2e: { outcomes: portOut('ok'), status: ['completed'] },
  },
  // The stubbed token endpoint answers without an access_token, so the node takes its error exit after signing the JWT.
  'sheets.append': {
    config: { credentials: SERVICE_ACCOUNT_JSON, spreadsheetId: '1AbCdEfGhIjKlMnOpQrStUv', sheet: 'Leads', values: { name: 'Asha', phone: '9876543210' } },
    happy: out('error'),
    e2e: { outcomes: portOut('error'), status: ['completed'] },
  },

  // Google nodes need a connection from the pool; the stubbed boundaries have none, so every action takes its failed exit.
  'gmail.send': { config: { connectionId: GOOGLE_CONN, to: 'a@example.com', subject: 'Hi', body: 'Hello' }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'gmail.reply': { config: { connectionId: GOOGLE_CONN, messageId: 'm1', body: 'Thanks' }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'gmail.search': { config: { connectionId: GOOGLE_CONN, query: 'is:unread' }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'gmail.get': { config: { connectionId: GOOGLE_CONN, messageId: 'm1' }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'gmail.label': { config: { connectionId: GOOGLE_CONN, messageId: 'm1', add: ['INBOX'] }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'gmail.mark_read': { config: { connectionId: GOOGLE_CONN, messageId: 'm1', state: 'read' }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'trigger.gmail': { config: { connectionId: GOOGLE_CONN, query: 'is:unread' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  'calendar.create': { config: { connectionId: GOOGLE_CONN, title: 'Demo', start: '2027-01-05T10:00', durationMinutes: 30 }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'calendar.update': { config: { connectionId: GOOGLE_CONN, eventId: 'e1', title: 'Demo 2' }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'calendar.cancel': { config: { connectionId: GOOGLE_CONN, eventId: 'e1' }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'calendar.get': { config: { connectionId: GOOGLE_CONN, eventId: 'e1' }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'calendar.list': { config: { connectionId: GOOGLE_CONN, from: '2027-01-05', to: '2027-01-06' }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'calendar.find_slots': { config: { connectionId: GOOGLE_CONN, calendars: 'primary', days: 3 }, happy: out('failed'), e2e: { outcomes: portOut('failed'), status: ['completed'] } },
  'trigger.calendar': { config: { connectionId: GOOGLE_CONN, mode: 'starting_soon', minutesBefore: 15 }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },

  // ---- second wave ----

  'flow.dedupe': {
    config: { window: 30, key: 'e2e-key' },
    happy: out('first'),
    // A fresh workflow and contact: the first time through. The repeat is in the dedicated test of workflow-nodes-e2e.
    e2e: { outcomes: portOut('first'), status: ['completed'] },
  },
  'flow.business_hours': {
    config: { days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], start: '10:00', end: '19:00' },
    happy: { kind: 'delay' },
    // Inside the hours it passes straight through, outside it waits for the opening: both are right, depending on the clock.
    e2e: { outcomes: portOut('out'), status: ['completed', 'waiting'] },
  },
  'wait.any': {
    config: { events: ['whatsapp.reply', 'webhook'], timeoutMinutes: 30 },
    happy: { kind: 'wait' },
    resume: { event: ev('whatsapp.reply', { text: 'hi' }), port: 'whatsapp.reply' },
    stray: ev('call.ended', { callId: 'x' }),
    e2e: { outcomes: [], status: ['waiting'], after: { event: ev('webhook', { x: 1 }), outcomes: portOut('webhook'), status: ['completed'] } },
  },
  'event.emit': {
    config: { name: 'e2e.helpdesk.closed', data: { reason: 'resolved' } },
    happy: out('out'),
    // Nothing waits on the name here; the dedicated test makes a second run wait for it.
    e2e: { outcomes: portOut('out'), status: ['completed'] },
  },
  'data.math': {
    config: { expression: '(2 + 3) * 4', name: 'total', decimals: 2 },
    happy: out('ok'),
    e2e: {
      outcomes: portOut('ok'),
      status: ['completed'],
      check: async ({ q, runId }) => {
        const r = await q(`SELECT output FROM workflow_steps WHERE run_id = $1 AND node_id = 'n'`, [runId])
        if (r.rows[0].output.result !== 20) throw new Error(`the sum is ${JSON.stringify(r.rows[0].output)}`)
        const v = await q(`SELECT context->'vars'->'total' AS total FROM workflow_runs WHERE id = $1`, [runId])
        if (Number(v.rows[0].total) !== 20) throw new Error(`vars.total is ${JSON.stringify(v.rows[0].total)}`)
      },
    },
  },
  'run.meta': {
    config: { values: { order: 'A-1', stage: 'paid' } },
    happy: out('out'),
    e2e: {
      outcomes: portOut('out'),
      status: ['completed'],
      check: async ({ q, runId }) => {
        const r = await q(`SELECT meta FROM workflow_runs WHERE id = $1`, [runId])
        if (r.rows[0].meta?.order !== 'A-1' || r.rows[0].meta?.stage !== 'paid') throw new Error(`meta is ${JSON.stringify(r.rows[0].meta)}`)
      },
    },
  },
  'data.random': {
    config: { mode: 'integer', min: 5, max: 5, values: ['a', 'b'], name: 'pick' },
    happy: out('out'),
    e2e: {
      outcomes: portOut('out'),
      status: ['completed'],
      check: async ({ q, runId }) => {
        const r = await q(`SELECT context->'vars'->'pick' AS pick FROM workflow_runs WHERE id = $1`, [runId])
        if (Number(r.rows[0].pick) !== 5) throw new Error(`pick is ${JSON.stringify(r.rows[0].pick)}`)
      },
    },
  },
  'data.json': {
    config: { mode: 'parse', source: '{"city":"Pune","count":2}' },
    happy: out('ok'),
    e2e: {
      outcomes: portOut('ok'),
      status: ['completed'],
      check: async ({ q, runId }) => {
        const r = await q(`SELECT context->'vars' AS vars FROM workflow_runs WHERE id = $1`, [runId])
        if (r.rows[0].vars.city !== 'Pune' || r.rows[0].vars.count !== 2) throw new Error(`vars are ${JSON.stringify(r.rows[0].vars)}`)
      },
    },
  },

  'ai.score': {
    config: { text: 'I want 100 pieces today', rubric: 'High when they want to buy now' },
    happy: out('hot'),
    env: { ai: '{"score": 85, "reason": "wants to buy now"}' },
    e2e: { ai: '{"score": 85, "reason": "wants to buy now"}', outcomes: portOut('hot'), status: ['completed'] },
  },
  'ai.decide': {
    config: { question: 'Is the customer asking for a refund?', text: 'I want my money back' },
    happy: out('yes'),
    env: { ai: 'yes' },
    e2e: { ai: 'yes', outcomes: portOut('yes'), status: ['completed'] },
  },
  'ai.answer': {
    config: { question: 'Do you deliver to Pune?' },
    happy: out('answered'),
    env: { ai: '{"answer":"We deliver to Pune in 3 days.","confidence":90}' },
    // The store facts come from the real read tools: with none to draw on the node says "unsure" rather than guess.
    e2e: { ai: '{"answer":"We deliver to Pune in 3 days.","confidence":90}', outcomes: portOut('answered', 'unsure'), status: ['completed'] },
  },
  'ai.moderate': {
    config: { text: 'Where is my order?' },
    happy: out('safe'),
    env: { ai: 'safe' },
    e2e: { ai: 'safe', outcomes: portOut('safe'), status: ['completed'] },
  },

  'contact.consent': {
    config: { consent: '{{input.whatsapp_opt_in}}', wording: 'Send me updates from Jeffi Stores on WhatsApp', source: 'Website signup form', proof: '{{input.submission_id}}' },
    trigger: { whatsapp_opt_in: 'yes', submission_id: 'sub-1' },
    happy: out('yes'),
    e2e: {
      contact: { consent: false },
      row: { whatsapp_opt_in: 'yes', submission_id: 'sub-1' },
      outcomes: portOut('yes'),
      status: ['completed'],
      check: async ({ q, contactId }) => {
        const r = await q(`SELECT consent_whatsapp_at, consent_evidence FROM outreach_contacts WHERE id = $1`, [contactId])
        const ev = r.rows[0]?.consent_evidence
        if (!r.rows[0]?.consent_whatsapp_at || ev?.source !== 'Website signup form' || ev?.proof !== 'sub-1' || ev?.via !== 'workflow') throw new Error(`consent is ${JSON.stringify(r.rows[0])}`)
        const e = await q(`SELECT count(*)::int AS n FROM outreach_events WHERE contact_id = $1 AND kind = 'consent_recorded'`, [contactId])
        if (e.rows[0].n !== 1) throw new Error(`consent_recorded events: ${e.rows[0].n}`)
      },
    },
  },
  'contact.check': {
    config: { channel: 'whatsapp' },
    happy: out('ok'),
    e2e: { outcomes: portOut('ok'), status: ['completed'] },
  },

  'store.payment_link': { config: {}, happy: out('ok'), e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] } },
  'store.review_request': { config: { product: 'p1' }, happy: out('ok'), e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] } },
  'store.track_shipment': { config: { order: 'JS-1' }, happy: out('ok'), e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] } },
  'store.product_search': {
    config: { query: 'kurta', limit: 3 },
    happy: out('found'),
    env: { toolData: { products: [{ id: 'p1', name: 'Kurta' }] } },
    e2e: { outcomes: portOut('found', 'none', 'error'), status: ['completed'] },
  },
  'store.product_link': { config: { product: 'kurta-blue' }, happy: out('ok'), e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] } },
  'store.checkout_link': { config: { via: 'sms' }, happy: out('ok'), e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] } },
  'store.cod_confirm': { config: { confirmed: 'yes', note: 'Confirmed on the call' }, happy: out('ok'), e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] } },
  'store.preview': {
    config: { name: 'Sharma Sweets', category: 'sweet shop', products: 'Kaju katli 500' },
    happy: out('ok'),
    e2e: {
      outcomes: portOut('ok'),
      status: ['completed'],
      check: async ({ q, contactId }) => {
        const r = await q(`DELETE FROM store_previews WHERE source = 'contact' AND source_ref = $1 RETURNING name, own_products`, [contactId])
        if (r.rows[0]?.name !== 'Sharma Sweets' || r.rows[0].own_products !== 1) throw new Error(`the preview is ${JSON.stringify(r.rows)}`)
      },
    },
  },
  'support.ticket': { config: { summary: 'The customer asks for a refund', priority: 'high' }, happy: out('ok'), e2e: { outcomes: portOut('ok', 'error'), status: ['completed'] } },

  'human.task': {
    config: { title: 'Call the customer back', details: 'They asked for a call', assignee: 'Support', timeoutMinutes: 60 },
    happy: { kind: 'wait' },
    prior: { status: 'pending', task: true, title: 'Call the customer back' },
    resume: { event: ev('approval.decided', { decision: 'done', by: 'staff1' }), port: 'done' },
    stray: ev('approval.decided', { decision: 'approve', by: 'staff1' }),
    e2e: { outcomes: [], status: ['waiting'], after: { event: ev('approval.decided', { runId: '$run', nodeId: 'n', decision: 'done', by: 'staff1' }), outcomes: portOut('done'), status: ['completed'] } },
  },
  ...MESSAGING_FIXTURES(),
  ...AI_VOICE_FIXTURES(),
  ...APPS_FIXTURES(),
  ...CORE_FIXTURES(),
}
