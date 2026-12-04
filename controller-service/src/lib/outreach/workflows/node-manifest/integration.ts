import type { NodeSpec } from './types'

export const INTEGRATION_NODES: Record<string, NodeSpec> = {
  tool: {
    label: 'Run a tool',
    category: 'integration',
    description: 'Runs any outreach tool (order lookup, review link, support ticket…) with the arguments you give.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'tool', label: 'Tool', kind: 'tool', required: true },
      { key: 'args', label: 'Arguments', kind: 'args' },
    ],
  },
  'http.request': {
    label: 'HTTP request',
    category: 'integration',
    description: 'Calls an https URL (n8n, Zapier, your API) with the run as JSON; the JSON answer is kept as this node’s output.',
    ports: ['ok', 'error'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'True for a 2xx answer.' },
      { key: 'status', type: 'number', help: 'The HTTP status.' },
      { key: 'body', type: 'object', help: 'The parsed answer (JSON or text).' },
      { key: 'error', type: 'string', help: 'http_<status> or the failure, on the error exit.' },
    ],
    fields: [
      { key: 'url', label: 'URL (https)', kind: 'text', required: true },
      { key: 'method', label: 'Method', kind: 'select', default: 'POST', options: [{ value: 'POST', label: 'POST' }, { value: 'GET', label: 'GET' }] },
      { key: 'headers', label: 'Headers', kind: 'args', help: 'Values may use {{secrets.NAME}}: WORKFLOW_SECRET_NAME in the platform secrets.' },
      { key: 'body', label: 'Extra body fields', kind: 'args' },
      { key: 'connectionId', label: 'Connection', kind: 'connection', help: 'Optional. A connection from Settings → Connections; it adds the auth when the request is sent.' },
      { key: 'sendInDryRun', label: 'Send in dry runs', kind: 'boolean', default: false, help: 'A dry run sends GET requests only; turn this on for a POST that changes nothing.' },
    ],
  },
}
