import { IDS, ev, type Happy, type NodeFixture } from '../node-fixtures'

// Fixtures of this family's new service nodes, one per manifest key (sub-nodes are exempt). A function: node-fixtures.ts calls it after its helpers exist.
const out = (port: string): Happy => ({ kind: 'next', port })
const portOut = (...ports: string[]) => ports.map(p => `port:${p}`)

const INBOUND = '55555555-5555-4555-8555-555555555555'

export const AI_VOICE_FIXTURES = (): Record<string, NodeFixture> => ({
  // Place call. The agent is named on the call itself here (the older place for it); the attached AI Agent's own is read the same way.
  phone_call: {
    config: { operation: 'place', to: '{{input.phone}}', skillId: IDS.agent },
    happy: { kind: 'wait' },
    prior: { callId: 'call1', jobId: 'job1' },
    resume: { event: ev('call.ended', { callId: 'call1', answered: true }), port: 'out' },
    // Outside the calling window the dialler reschedules (the run waits, blocked); inside it the call is placed (voice client mocked) and it waits for the end. Every way a call ends leaves by "out", with the status on the item.
    e2e: { agents: true, outcomes: portOut('out'), status: ['waiting', 'completed'] },
  },
  // Answer call, the default operation of Call Flow; Get last call, Wait for a call event, Wait to call back and Raise a call event share its executor table.
  call_flow: {
    config: { operation: 'answer', callId: INBOUND, skillId: IDS.agent },
    happy: { kind: 'wait' },
    prior: { callId: INBOUND, jobId: 'job1' },
    resume: { event: ev('call.ended', { callId: INBOUND, answered: true }), port: 'out' },
    // No inbound call row under that id in the test DB: the item says failed (no_inbound_call) and nothing is dialled.
    e2e: { agents: true, outcomes: portOut('out'), status: ['completed'] },
  },
  // As a step: with no tools and no memory the agent answers straight from the gateway; the tool loop has its own unit tests.
  ai_agent: {
    config: { instruction: 'You are the support agent of a store.', message: 'Where is my order?' },
    happy: out('out'),
    env: { ai: 'It ships tomorrow.' },
    e2e: { ai: 'It ships tomorrow.', outcomes: portOut('out'), status: ['completed'] },
  },
  agent_handover: {
    config: { operation: 'agent', skillId: IDS.agent },
    happy: { kind: 'wait' },
    prior: { jobId: 'job1' },
    resume: { event: ev('agent.finished', { jobId: 'job1', status: 'completed', outcome: 'sold' }), port: 'done' },
    stray: ev('agent.finished', { jobId: 'not-mine', status: 'completed' }),
    e2e: { agents: true, outcomes: [], status: ['waiting'], after: { event: ev('agent.finished', { jobId: '$node.jobId', status: 'completed', outcome: 'sold' }), outcomes: portOut('done'), status: ['completed'] } },
  },
  memory_manager: { config: { operation: 'insert', text: 'Where is my order JS-1?', key: 'support' }, happy: out('out'), e2e: { outcomes: portOut('out'), status: ['completed'] } },
  llm_chain: { config: { operation: 'write', prompt: 'Thank them for ordering' }, happy: out('ok'), env: { ai: 'Thank you for ordering!' }, e2e: { ai: 'Thank you for ordering!', outcomes: portOut('ok'), status: ['completed'] } },
  text_classifier: {
    config: { operation: 'classify', text: 'I want to buy it', labels: ['interested', 'later'] },
    happy: out('interested'),
    env: { ai: 'interested' },
    e2e: { ai: 'interested', outcomes: portOut('interested'), status: ['completed'] },
  },
  information_extractor: {
    config: { operation: 'extract', text: 'Order A1 for Pune', fields: ['city'] },
    happy: out('ok'),
    env: { ai: '{"city":"Pune"}' },
    e2e: { ai: '{"city":"Pune"}', outcomes: portOut('ok'), status: ['completed'] },
  },
  sentiment_analysis: { config: { text: 'Great service' }, happy: out('positive'), env: { ai: 'positive' }, e2e: { ai: 'positive', outcomes: portOut('positive'), status: ['completed'] } },
  summarize: { config: { text: 'A long customer message about a late delivery.' }, happy: out('ok'), env: { ai: 'Late delivery.' }, e2e: { ai: 'Late delivery.', outcomes: portOut('ok'), status: ['completed'] } },
  guardrails: { config: { text: 'Where is my order?' }, happy: out('pass'), env: { ai: 'safe' }, e2e: { ai: 'safe', outcomes: portOut('pass'), status: ['completed'] } },
})
