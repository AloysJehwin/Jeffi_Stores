import { casePorts, saveAs } from './shared'
import type { FieldSpec, NodeSpec } from './types'

export const AI_NODES: Record<string, NodeSpec> = {
  // AI (all through the AI gateway)
  'ai.agent': {
    label: 'AI agent',
    category: 'ai',
    description: "Hands the contact to an agent (its skill and tools) until it sets an outcome or hands off. The agent's own skill decides whether it calls or writes on WhatsApp.",
    ports: ['done', 'handed_off', 'failed'],
    fields: [
      { key: 'skillId', label: 'Agent', kind: 'skill', required: true },
      { key: 'context', label: 'What the agent knows', kind: 'args', fillFromInputs: true, help: 'Name → value or expression. Empty: every workflow input.' },
      { key: 'instruction', label: 'Goal for this step', kind: 'textarea', help: "Added to the agent's prompt." },
      { key: 'inputs', label: 'Agent inputs', kind: 'args', help: "The agent's declared inputs by name; the phone, name and language fill themselves, other inputs fall back to {{input.<name>}}." },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 4320 },
    ],
    waits: true,
    channel: true,
  },
  'ai.classify': {
    label: 'Classify reply',
    category: 'ai',
    description: 'Sorts a text (usually the last reply) into one of your labels; one exit per label, plus "other".',
    ports: casePorts('labels', 'other'),
    outputs: [
      { key: 'label', type: 'string', help: 'The chosen label, or other.' },
    ],
    fields: [
      { key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'labels', label: 'Labels', kind: 'labels', required: true, default: ['interested', 'not_interested', 'later'] },
      { key: 'instruction', label: 'How to decide', kind: 'textarea' },
    ],
  },
  'ai.respond': {
    label: 'AI reply',
    category: 'ai',
    description: 'Writes a WhatsApp reply from your instruction and the conversation so far, and sends it.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'instruction', label: 'What to say', kind: 'textarea', required: true },
      { key: 'skillId', label: 'Voice and facts from agent', kind: 'skill' },
    ],
    channel: true,
  },

  // Agents working together
  'agent.router': {
    label: 'Route to agent',
    category: 'ai',
    description: 'A supervisor: reads a text and picks the agent whose title and description fit it best. One exit per agent, plus "none".',
    ports: casePorts('agents', 'none'),
    fields: [
      { key: 'agents', label: 'Agents to choose from', kind: 'agents', required: true },
      { key: 'text', label: 'Text to route', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'instruction', label: 'How to decide', kind: 'textarea', help: 'Optional: rules for the supervisor, like "refund requests always go to billing".' },
    ],
  },
  'agent.team': {
    label: 'Agent team',
    category: 'ai',
    description: 'Gives the same contact and inputs to several agents (one job each) and waits until all have finished, or the time runs out.',
    ports: ['done', 'partial', 'failed'],
    fields: [
      { key: 'agents', label: 'Agents', kind: 'agents', required: true },
      { key: 'context', label: 'What the agents know', kind: 'args', fillFromInputs: true, help: 'Name → value or expression. Empty: every workflow input.' },
      { key: 'instruction', label: 'Instruction', kind: 'textarea', help: "Added to each agent's prompt." },
      { key: 'inputs', label: 'Agent inputs', kind: 'args', help: 'Each agent’s declared inputs by name; the phone, name and language fill themselves.' },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 4320 },
    ],
    waits: true,
    channel: true,
  },

  // AI helpers (through the AI gateway)
  'ai.extract': {
    label: 'Extract fields',
    category: 'ai',
    description: 'Pulls named facts out of a text (a name, an order number, a date) into {{vars.<field>}}.',
    ports: ['ok', 'error', 'invalid'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'False when nothing could be read.' },
      { key: 'fields', type: 'object', help: 'The extracted values by name.' },
      { key: 'data', type: 'object', help: 'The answer, checked against the output schema when one is set.' },
    ],
    fields: [
      { key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'fields', label: 'Fields to extract', kind: 'labels', required: true, help: 'Short names like order_number or city.' },
      { key: 'instruction', label: 'Hints', kind: 'textarea' },
      { key: 'schema', label: 'Output schema (JSON, optional)', kind: 'textarea', help: 'A JSON schema the answer must match (type, required, properties, items, enum). The answer is checked, asked again once if it does not fit, and takes "invalid" if it still does not. It is then {{nodes.<id>.data}}.' },
    ],
  },
  'ai.summarize': {
    label: 'Summarize',
    category: 'ai',
    description: 'Shortens a text. The result is {{nodes.<id>.summary}}.',
    ports: ['ok', 'error'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'False when no summary came back.' },
      { key: 'summary', type: 'string', help: 'The summary.' },
    ],
    fields: [
      { key: 'text', label: 'Text', kind: 'text', required: true },
      {
        key: 'style',
        label: 'Style',
        kind: 'select',
        default: 'short',
        options: [
          { value: 'short', label: 'One or two sentences' },
          { value: 'bullets', label: 'Bullet points' },
          { value: 'detailed', label: 'A short paragraph' },
        ],
      },
    ],
  },
  'ai.translate': {
    label: 'Translate',
    category: 'ai',
    description: 'Translates a text. The result is {{nodes.<id>.text}}.',
    ports: ['ok', 'error'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'False when no translation came back.' },
      { key: 'text', type: 'string', help: 'The translated text.' },
      { key: 'language', type: 'string', help: 'The language it was translated to.' },
    ],
    fields: [
      { key: 'text', label: 'Text', kind: 'text', required: true },
      { key: 'language', label: 'Translate into', kind: 'text', required: true, default: 'Hindi' },
    ],
  },
  'ai.sentiment': {
    label: 'Sentiment',
    category: 'ai',
    description: 'Reads the mood of a text. If the AI cannot be reached it takes "neutral", never a guess.',
    ports: ['positive', 'neutral', 'negative'],
    outputs: [
      { key: 'sentiment', type: 'string', help: 'positive, neutral or negative.' },
    ],
    fields: [
      { key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'instruction', label: 'How to decide', kind: 'textarea' },
    ],
  },
  'ai.generate': {
    label: 'Write text',
    category: 'ai',
    description: 'Writes a message or a piece of text from your prompt. The result is {{nodes.<id>.text}}; it is not sent.',
    ports: ['ok', 'error', 'invalid'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'False when nothing came back.' },
      { key: 'text', type: 'string', help: 'The generated text.' },
      { key: 'data', type: 'object', help: 'The answer, checked against the output schema when one is set.' },
    ],
    fields: [
      { key: 'prompt', label: 'What to write', kind: 'textarea', required: true },
      { key: 'context', label: 'Facts to use', kind: 'text', help: 'Text the writer may draw on, for example {{nodes.summary.summary}}.' },
      { key: 'maxChars', label: 'Up to (characters)', kind: 'number', default: 400 },
      { key: 'schema', label: 'Output schema (JSON, optional)', kind: 'textarea', help: 'To get structured data instead of free text: a JSON schema the answer must match. It is checked, asked again once if it does not fit, and takes "invalid" if it still does not. The result is {{nodes.<id>.data}}.' },
    ],
  },
  'ai.tool_agent': {
    label: 'AI agent with tools',
    category: 'ai',
    description: 'Answers a message with an AI that may call your callable workflows ("Called by another workflow") as tools, each described by its declared inputs, and can remember the conversation. The answer is {{nodes.<id>.text}}; it is not sent.',
    ports: ['done', 'error'],
    fields: [
      { key: 'instruction', label: 'Role and rules', kind: 'textarea', required: true, help: 'Who the agent is and what it may do, like "You are the support agent of a store. Look up the order before answering."' },
      { key: 'message', label: 'Message to answer', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'tools', label: 'Workflows it may call', kind: 'workflows', help: 'Published workflows that start with "Called by another workflow". At most 8.' },
      { key: 'maxToolCalls', label: 'Most tool calls', kind: 'number', default: 5 },
      { key: 'remember', label: 'Remember the conversation', kind: 'boolean', default: false, help: 'Keeps a summary and the latest messages per contact, in the database.' },
      { key: 'rememberTurns', label: 'Latest messages to keep', kind: 'number', default: 6, help: 'Older messages are folded into the summary.' },
      { key: 'memoryKey', label: 'Memory name', kind: 'text', help: 'Optional: separate memories per topic.' },
      { key: 'subjectKey', label: 'Remember by (runs with no contact)', kind: 'text', help: 'For a run with no contact: the value to remember by, like an email address.' },
    ],
  },

  // Second wave: AI helpers (through the AI gateway)
  'ai.score': {
    label: 'Score',
    category: 'ai',
    description: 'Scores a text from 0 to 100 against your rubric and sorts it into hot, warm or cold. If the AI cannot be reached it takes "error", never a guess.',
    ports: ['hot', 'warm', 'cold', 'error'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'False when it could not be scored.' },
      { key: 'score', type: 'number', help: 'The score.' },
      { key: 'band', type: 'string', help: 'The band the score fell in.' },
      { key: 'reason', type: 'string', help: 'Why, in a sentence.' },
    ],
    fields: [
      { key: 'text', label: 'Text to score', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'rubric', label: 'Rubric', kind: 'textarea', required: true, help: 'What makes a high score, in plain words.' },
      { key: 'hot', label: 'Hot from', kind: 'number', default: 70, help: 'A score at or above this is hot.' },
      { key: 'warm', label: 'Warm from', kind: 'number', default: 40, help: 'At or above this (and below hot) is warm; the rest is cold.' },
      saveAs('Keeps the score as {{vars.<name>}}.'),
    ],
  },
  'ai.decide': {
    label: 'Decide yes or no',
    category: 'ai',
    description: 'Answers a yes/no question about a text. When the AI is unsure or cannot be reached it takes "unsure".',
    ports: ['yes', 'no', 'unsure'],
    outputs: [
      { key: 'answer', type: 'string', help: 'yes, no or unsure.' },
    ],
    fields: [
      { key: 'question', label: 'Question', kind: 'textarea', required: true, help: 'For example: Is the customer asking for a refund?' },
      { key: 'text', label: 'Text to read', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
    ],
  },
  'ai.answer': {
    label: 'Answer a question',
    category: 'ai',
    description: 'Answers a customer’s question from the store’s details and matching products, only from those facts. "unsure" when they do not cover it or the AI is not sure.',
    ports: ['answered', 'unsure'],
    outputs: [
      { key: 'answered', type: 'boolean', help: 'Whether it found an answer.' },
      { key: 'answer', type: 'string', help: 'The answer.' },
      { key: 'confidence', type: 'number', help: 'How sure it is, 0 to 1.' },
    ],
    fields: [
      { key: 'question', label: 'Question', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'instruction', label: 'Style', kind: 'textarea', help: 'Optional: tone or rules, like "short, friendly, in the customer’s language".' },
      { key: 'minConfidence', label: 'Answer only when at least this sure', kind: 'number', default: 60, help: '0 to 100.' },
    ],
  },
  'ai.moderate': {
    label: 'Check a message',
    category: 'ai',
    description: 'Sorts a message into safe, abusive or spam. If the AI cannot be reached it takes "safe".',
    ports: ['safe', 'abusive', 'spam'],
    outputs: [
      { key: 'verdict', type: 'string', help: 'safe or flagged.' },
    ],
    fields: [{ key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}', help: 'The message to check, usually the customer’s last reply.' }],
  },
}

// WP3.2: AI nodes run for real in dry runs (through the gateway, billed); this switch returns the node's pin or a stub
// instead. Channel nodes (ai.respond, ai.agent, agent.team) never run in a dry run, so they don't get it.
const SKIP_AI: FieldSpec = { key: 'skipAiInDryRun', label: 'Skip AI in dry runs', kind: 'boolean', default: false, help: 'In a dry run, return the pinned output (or a stub) instead of calling the AI.' }
for (const [type, spec] of Object.entries(AI_NODES)) if (!spec.channel) AI_NODES[type] = { ...spec, fields: [...spec.fields, SKIP_AI] }
