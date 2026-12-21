import type { NodeSpec } from './types'

export const WEBHOOK_NODES: Record<string, NodeSpec> = {
  'wait.webhook': {
    deprecated: { replacedBy: 'flow.wait' },
    label: 'Wait for a webhook call',
    category: 'wait',
    description: "Parks the run until an outside system POSTs to a single-use resume URL, or the time runs out. The URL is {{nodes.<id>.resumeUrl}} once the run is waiting (shown on the run page); the call's body is the output.",
    ports: ['out', 'timeout'],
    fields: [{ key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 1440 }],
    waits: true,
    outputs: [
      { key: 'body', help: 'The JSON body of the call (or its text). Its top-level fields are also readable directly.' },
      { key: 'headers', help: 'A few headers of the call (content type, user agent, request id).' },
      { key: 'resumeUrl', help: 'While waiting: the URL to call.' },
      { key: 'token', help: 'While waiting: the random token in that URL.' },
    ],
  },
  'webhook.respond': {
    label: 'Respond to Webhook',
    app: 'Core',
    icon: 'webhook',
    category: 'integration',
    description: 'Answers the caller of a webhook trigger that is set to answer "when the run finishes or responds": status, headers and body. The run goes on afterwards.',
    ports: ['out'],
    fields: [
      { key: 'status', label: 'Status code', kind: 'number', default: 200 },
      { key: 'headers', label: 'Headers', kind: 'args', help: 'Name and value pairs; cookies and length headers are ignored.' },
      { key: 'body', label: 'Body', kind: 'textarea', aiWrite: false, help: 'JSON or text; {{templates}} allowed.' },
    ],
    outputs: [
      { key: 'status', help: 'The status sent.' },
      { key: 'body', help: 'The body sent.' },
    ],
  },
}
