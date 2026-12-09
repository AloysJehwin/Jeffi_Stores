import { ev, type Happy, type NodeFixture } from '../node-fixtures'

// Fixtures of this family's new service nodes, one per manifest key. A function: node-fixtures.ts calls it after its helpers exist.
// Each fixture drives one operation of the node (the one with the most to check); the others are covered by their tools' own tests.

const out = (port: string): Happy => ({ kind: 'next', port })
const portOut = (...ports: string[]) => ports.map(p => `port:${p}`)

export const APPS_FIXTURES = (): Record<string, NodeFixture> => ({
  // Publish: takes the site live, and goes on waiting when the design is still running.
  showcase: {
    config: { resource: 'site', operation: 'publish' },
    happy: out('out'),
    waitingEnv: { toolData: { publishQueued: true } },
    resume: { event: ev('site.published', { siteId: 's1' }), port: 'out' },
    e2e: { skip: 'publishes a real site; covered by outreach-build.test', outcomes: [], status: [] },
  },

  // Tag: a write on the contact, checked in the DB.
  contacts: {
    config: { operation: 'tag', tags: ['vip'] },
    happy: out('out'),
    e2e: {
      outcomes: portOut('out'),
      status: ['completed'],
      check: async ({ q, contactId }) => {
        const r = await q(`SELECT extra->'tags' AS tags FROM outreach_contacts WHERE id = $1`, [contactId])
        if (JSON.stringify(r.rows[0].tags) !== JSON.stringify(['vip'])) throw new Error(`tags are ${JSON.stringify(r.rows[0].tags)}`)
      },
    },
  },

  // Order: Get. The order does not exist for this phone on the test DB: the item says found false (or the store refuses, with a reason).
  jeffi_stores: {
    config: { resource: 'order', operation: 'get', order: 'JS-1' },
    happy: out('out'),
    e2e: { outcomes: portOut('out'), status: ['completed', 'failed'] },
  },

  // Send and wait for approval: parks until a staff member decides, then leaves by its one exit.
  team: {
    config: { operation: 'send_for_approval', title: 'Refund 500', timeoutMinutes: 60 },
    happy: { kind: 'wait' },
    prior: { status: 'pending', approvalsNeeded: 1, approvals: [] },
    resume: { event: ev('approval.decided', { decision: 'approve', by: 'staff1' }), port: 'out' },
    stray: ev('approval.decided', { decision: 'maybe', by: 'staff1' }),
    e2e: { outcomes: [], status: ['waiting'], after: { event: ev('approval.decided', { runId: '$run', nodeId: 'n', decision: 'approve', by: 'staff1' }), outcomes: portOut('out'), status: ['completed'] } },
  },
})
