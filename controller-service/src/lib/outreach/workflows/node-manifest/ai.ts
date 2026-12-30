import { forOps, serviceFields, TOOL_FIELDS } from './ops'
import { casePorts, saveAs } from './shared'
import type { FieldSpec, NodeSpec, OperationSpec } from './types'
import { aboutUsNotice } from '../../about-us'

const HANDOVER_OPERATIONS: readonly OperationSpec[] = [
  { value: 'agent', label: 'Hand over to an agent', description: 'Gives the contact to a saved agent until it sets an outcome or hands off.', ports: ['done', 'handed_off', 'failed'], outputs: [{ key: 'jobId', type: 'string', help: 'The agent job.' }, { key: 'status', type: 'string', help: 'completed, handed_off or failed.' }, { key: 'outcome', type: 'string', help: 'What the agent recorded.' }] },
  { value: 'team', label: 'Hand over to a team', description: 'Gives the same contact and inputs to several agents and waits until all have finished.', ports: ['done', 'partial', 'failed'], outputs: [{ key: 'results', type: 'array', help: 'One row per agent: { skillId, agent, jobId, status, outcome }.' }] },
]

const CHAIN_WRITE_OPERATIONS: readonly OperationSpec[] = [
  { value: 'write', label: 'Write text', description: 'Writes a message or a piece of text from a prompt; it is not sent.', ports: ['ok', 'error', 'invalid'], outputs: [{ key: 'ok', type: 'boolean', help: 'False when nothing came back.' }, { key: 'text', type: 'string', help: 'The generated text.' }, { key: 'data', type: 'object', help: 'The answer, checked against the output schema when one is set.' }] },
  { value: 'translate', label: 'Translate', description: 'Translates a text.', ports: ['ok', 'error'], outputs: [{ key: 'ok', type: 'boolean', help: 'False when no translation came back.' }, { key: 'text', type: 'string', help: 'The translated text.' }, { key: 'language', type: 'string', help: 'The language it was translated to.' }] },
  { value: 'answer', label: 'Answer a question', description: 'Answers a customer’s question from the store’s details and matching products, only from those facts; "unsure" when they do not cover it.', ports: ['answered', 'unsure'], outputs: [{ key: 'answered', type: 'boolean', help: 'Whether it found an answer.' }, { key: 'answer', type: 'string', help: 'The answer.' }, { key: 'confidence', type: 'number', help: 'How sure it is, 0 to 1.' }] },
]

const CLASSIFIER_OPERATIONS: readonly OperationSpec[] = [
  { value: 'classify', label: 'Classify', description: 'Sorts a text into one of your labels; one exit per label, plus "other".', outputs: [{ key: 'label', type: 'string', help: 'The chosen label, or other.' }] },
  { value: 'decide', label: 'Decide yes or no', description: 'Answers a yes/no question about a text; "unsure" when it cannot tell.', ports: ['yes', 'no', 'unsure'], outputs: [{ key: 'answer', type: 'string', help: 'yes, no or unsure.' }] },
  { value: 'route', label: 'Route to an agent', description: 'Picks the agent whose title and description fit a text best; one exit per agent, plus "none".', outputs: [{ key: 'skillId', type: 'string', help: 'The chosen agent.' }, { key: 'agent', type: 'string', help: 'Its name.' }, { key: 'reason', type: 'string', help: 'Why, in a sentence.' }] },
]

const EXTRACTOR_OPERATIONS: readonly OperationSpec[] = [
  { value: 'extract', label: 'Extract fields', description: 'Pulls named facts out of a text (a name, an order number, a date).', ports: ['ok', 'error', 'invalid'], outputs: [{ key: 'ok', type: 'boolean', help: 'False when nothing could be read.' }, { key: 'fields', type: 'object', help: 'The extracted values by name.' }, { key: 'data', type: 'object', help: 'The answer, checked against the output schema when one is set.' }] },
  { value: 'score', label: 'Score', description: 'Scores a text from 0 to 100 against a rubric and sorts it into hot, warm or cold.', ports: ['hot', 'warm', 'cold', 'error'], outputs: [{ key: 'ok', type: 'boolean', help: 'False when it could not be scored.' }, { key: 'score', type: 'number', help: 'The score.' }, { key: 'band', type: 'string', help: 'The band the score fell in.' }, { key: 'reason', type: 'string', help: 'Why, in a sentence.' }] },
]

/** Exits of a Text Classifier: its operation's. */
const classifierPorts = (config: Record<string, unknown>): string[] =>
  config.operation === 'decide' ? ['yes', 'no', 'unsure'] : config.operation === 'route' ? casePorts('agents', 'none')(config) : casePorts('labels', 'other')(config)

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
      { key: 'schema', label: 'Output schema (JSON, optional)', kind: 'textarea', aiWrite: false, help: 'A JSON schema the answer must match (type, required, properties, items, enum). The answer is checked, asked again once if it does not fit, and takes "invalid" if it still does not. It is then {{nodes.<id>.data}}.' },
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
      { key: 'schema', label: 'Output schema (JSON, optional)', kind: 'textarea', aiWrite: false, help: 'To get structured data instead of free text: a JSON schema the answer must match. It is checked, asked again once if it does not fit, and takes "invalid" if it still does not. The result is {{nodes.<id>.data}}.' },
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

  // The n8n-style nodes (infra/docs/plans/WORKFLOW_N8N_NODES.md §3, §4). The retired types above keep their executors and are upgraded to these.
  ai_agent: {
    label: 'AI Agent',
    category: 'ai',
    app: 'AI',
    icon: 'robot',
    description:
      'An agent that thinks, uses its tools and answers. Under a Phone Call it is the call’s brain and talks to the caller live. On its own it answers a message and returns the text ({{nodes.<id>.text}}); it does not send it. Its Chat Model, Memory, tools and Structured Output hang under it.',
    ports: ['out', 'error'],
    slots: { model: 1, memory: 1, tool: null, output: 1 },
    fields: [
      { key: 'skillId', label: 'Agent', kind: 'skill', help: 'A saved agent: its voice, facts and rules. Needed when this is a Phone Call’s agent; on its own, optional.' },
      { key: 'instruction', label: 'Instructions', kind: 'textarea', help: 'Who the agent is and what it may do; added to the saved agent’s prompt.' },
      { key: 'aboutUsNotice', label: 'What the agent knows about us', kind: 'notice', help: aboutUsNotice() },
      { key: 'aboutUs', label: 'Your additions', kind: 'textarea', help: 'More it should know about us, a line each; it learns them after the list above. Only for agents that talk with businesses.' },
      { key: 'message', label: 'Message to answer', kind: 'text', help: 'When it runs as a step: the text it answers, for example {{nodes.reply.text}}. Not used on a call.' },
      { key: 'greeting', label: 'Greeting', kind: 'textarea', help: "What it says first on a call. Empty keeps the agent's own greeting." },
      { key: 'language', label: 'Language', kind: 'text', help: 'e.g. {{input.language}}; empty: the agent decides.' },
      { key: 'knowledge', label: 'What it knows', kind: 'json', help: "The facts it works from, as an expression like {{= $('Manual Trigger').item.json }} or a JSON object. Empty: every workflow input." },
      { key: 'inputs', label: 'Agent inputs', kind: 'args', help: "Values for the saved agent's declared inputs." },
      { key: 'chatHistory', label: 'Include the WhatsApp chat so far', kind: 'boolean', default: false, help: "When it runs as a step: adds the contact's WhatsApp conversation, so it can write the next message. Not used on a call." },
      { key: 'maxToolCallsPerTurn', label: 'Tool calls per turn', kind: 'number', default: 3, help: 'How many tools it may call before it answers (at most 10).' },
    ],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'False when no answer came back.' },
      { key: 'text', type: 'string', help: 'The answer.' },
      { key: 'output', type: 'object', help: 'The Structured Output fields, when one is attached.' },
      { key: 'toolCalls', type: 'array', help: 'The tools it called: { tool, input, output, ms }.' },
    ],
  },
  agent_handover: {
    label: 'Hand over to agent',
    category: 'ai',
    app: 'AI',
    icon: 'user-share',
    description: 'Gives the contact to a saved agent, or to a team of them, and waits until they finish (the agent’s own skill decides whether it calls or writes on WhatsApp). One exit per result.',
    ports: ['done', 'handed_off', 'failed'],
    fields: [
      ...serviceFields({ operations: HANDOVER_OPERATIONS }),
      { key: 'skillId', label: 'Agent', kind: 'skill', required: true, displayOptions: forOps(['agent']) },
      { key: 'agents', label: 'Agents', kind: 'agents', required: true, displayOptions: forOps(['team']) },
      { key: 'context', label: 'What the agent knows', kind: 'args', fillFromInputs: true, help: 'Name → value or expression. Empty: every workflow input.' },
      { key: 'instruction', label: 'Goal for this step', kind: 'textarea', help: "Added to the agent's prompt." },
      { key: 'inputs', label: 'Agent inputs', kind: 'args', help: "The agent's declared inputs by name; the phone, name and language fill themselves." },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 4320 },
    ],
    operations: HANDOVER_OPERATIONS,
    waits: true,
    channel: true,
  },
  llm_chain: {
    label: 'Basic LLM Chain',
    category: 'ai',
    app: 'AI',
    icon: 'link',
    description: 'One prompt through the AI gateway: write a text, translate one, or answer a customer’s question from the store’s facts.',
    ports: ['ok', 'error', 'invalid'],
    fields: [
      ...serviceFields({ operations: CHAIN_WRITE_OPERATIONS }),
      { key: 'prompt', label: 'What to write', kind: 'textarea', required: true, displayOptions: forOps(['write']) },
      { key: 'context', label: 'Facts to use', kind: 'text', displayOptions: forOps(['write']), help: 'Text the writer may draw on, for example {{nodes.summary.summary}}.' },
      { key: 'maxChars', label: 'Up to (characters)', kind: 'number', default: 400, displayOptions: forOps(['write']) },
      { key: 'schema', label: 'Output schema (JSON, optional)', kind: 'textarea', aiWrite: false, displayOptions: forOps(['write']), help: 'To get structured data instead of free text: a JSON schema the answer must match. It is checked, asked again once if it does not fit, and takes "invalid" if it still does not. The result is {{nodes.<id>.data}}.' },
      { key: 'text', label: 'Text', kind: 'text', required: true, displayOptions: forOps(['translate']) },
      { key: 'language', label: 'Translate into', kind: 'text', required: true, default: 'Hindi', displayOptions: forOps(['translate']) },
      { key: 'question', label: 'Question', kind: 'text', required: true, default: '{{nodes.last_reply.text}}', displayOptions: forOps(['answer']) },
      { key: 'instruction', label: 'Style', kind: 'textarea', displayOptions: forOps(['answer']), help: 'Optional: tone or rules, like "short, friendly, in the customer’s language".' },
      { key: 'minConfidence', label: 'Answer only when at least this sure', kind: 'number', default: 60, displayOptions: forOps(['answer']), help: '0 to 100.' },
      ...TOOL_FIELDS,
    ],
    operations: CHAIN_WRITE_OPERATIONS,
    usableAsTool: true,
    toolDescription: 'Writes, translates or answers with the AI gateway.',
  },
  text_classifier: {
    label: 'Text Classifier',
    category: 'ai',
    app: 'AI',
    icon: 'tags',
    description: 'Sorts a text: into one of your labels, yes or no, or to the agent that fits it best. One exit per result.',
    ports: classifierPorts,
    fields: [
      ...serviceFields({ operations: CLASSIFIER_OPERATIONS }),
      { key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'labels', label: 'Labels', kind: 'labels', required: true, default: ['interested', 'not_interested', 'later'], displayOptions: forOps(['classify']) },
      { key: 'question', label: 'Question', kind: 'textarea', required: true, displayOptions: forOps(['decide']), help: 'For example: Is the customer asking for a refund?' },
      { key: 'agents', label: 'Agents to choose from', kind: 'agents', required: true, displayOptions: forOps(['route']) },
      { key: 'instruction', label: 'How to decide', kind: 'textarea', displayOptions: forOps(['classify', 'route']), help: 'Optional rules, like "refund requests always go to billing".' },
      ...TOOL_FIELDS,
    ],
    operations: CLASSIFIER_OPERATIONS,
    usableAsTool: true,
    toolDescription: 'Sorts a text with the AI gateway.',
  },
  information_extractor: {
    label: 'Information Extractor',
    category: 'ai',
    app: 'AI',
    icon: 'file-search',
    description: 'Reads a text: pulls named facts out of it into {{vars.<field>}}, or scores it against your rubric.',
    ports: ['ok', 'error', 'invalid'],
    fields: [
      ...serviceFields({ operations: EXTRACTOR_OPERATIONS }),
      { key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'fields', label: 'Fields to extract', kind: 'labels', required: true, displayOptions: forOps(['extract']), help: 'Short names like order_number or city.' },
      { key: 'instruction', label: 'Hints', kind: 'textarea', displayOptions: forOps(['extract']) },
      { key: 'schema', label: 'Output schema (JSON, optional)', kind: 'textarea', aiWrite: false, displayOptions: forOps(['extract']), help: 'A JSON schema the answer must match (type, required, properties, items, enum). It is then {{nodes.<id>.data}}.' },
      { key: 'rubric', label: 'Rubric', kind: 'textarea', required: true, displayOptions: forOps(['score']), help: 'What makes a high score, in plain words.' },
      { key: 'hot', label: 'Hot from', kind: 'number', default: 70, displayOptions: forOps(['score']), help: 'A score at or above this is hot.' },
      { key: 'warm', label: 'Warm from', kind: 'number', default: 40, displayOptions: forOps(['score']), help: 'At or above this (and below hot) is warm; the rest is cold.' },
      { ...saveAs('Keeps the score as {{vars.<name>}}.'), displayOptions: forOps(['score']) },
      ...TOOL_FIELDS,
    ],
    operations: EXTRACTOR_OPERATIONS,
    usableAsTool: true,
    toolDescription: 'Reads facts or a score out of a text with the AI gateway.',
  },
  sentiment_analysis: {
    label: 'Sentiment Analysis',
    category: 'ai',
    app: 'AI',
    icon: 'mood-smile',
    description: 'Reads the mood of a text. If the AI cannot be reached it takes "neutral", never a guess.',
    ports: ['positive', 'neutral', 'negative'],
    outputs: [{ key: 'sentiment', type: 'string', help: 'positive, neutral or negative.' }],
    fields: [
      { key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}' },
      { key: 'instruction', label: 'How to decide', kind: 'textarea' },
      ...TOOL_FIELDS,
    ],
    usableAsTool: true,
    toolDescription: 'Reads the mood of a text.',
  },
  summarize: {
    label: 'Summarize',
    category: 'ai',
    app: 'AI',
    icon: 'list-details',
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
      ...TOOL_FIELDS,
    ],
    usableAsTool: true,
    toolDescription: 'Shortens a text.',
  },
  guardrails: {
    label: 'Guardrails',
    category: 'ai',
    app: 'AI',
    icon: 'shield-check',
    description: 'Checks a message before it goes on: "pass" when it is safe, "fail" when it is abusive or spam. {{nodes.<id>.verdict}} says which (safe, abusive or spam). If the AI cannot be reached it takes "pass".',
    ports: ['pass', 'fail'],
    outputs: [{ key: 'verdict', type: 'string', help: 'safe, abusive or spam.' }],
    fields: [{ key: 'text', label: 'Text', kind: 'text', required: true, default: '{{nodes.last_reply.text}}', help: 'The message to check, usually the customer’s last reply.' }, ...TOOL_FIELDS],
    usableAsTool: true,
    toolDescription: 'Checks whether a message is safe, abusive or spam.',
  },
}

// Retired types: hidden from the palette, upgraded to the node in `replacedBy` (migrate/ai-voice.ts); their executors stay.
const RETIRED: Record<string, string> = {
  'ai.agent': 'agent_handover',
  'agent.team': 'agent_handover',
  'ai.tool_agent': 'ai_agent',
  'ai.respond': 'ai_agent',
  'agent.router': 'text_classifier',
  'ai.classify': 'text_classifier',
  'ai.decide': 'text_classifier',
  'ai.extract': 'information_extractor',
  'ai.score': 'information_extractor',
  'ai.generate': 'llm_chain',
  'ai.translate': 'llm_chain',
  'ai.answer': 'llm_chain',
  'ai.sentiment': 'sentiment_analysis',
  'ai.summarize': 'summarize',
  'ai.moderate': 'guardrails',
}

// WP3.2: AI nodes run for real in dry runs (through the gateway, billed); this switch returns the node's pin or a stub
// instead. Channel nodes (ai.respond, ai.agent, agent.team) never run in a dry run, so they don't get it.
const SKIP_AI: FieldSpec = { key: 'skipAiInDryRun', label: 'Skip AI in dry runs', kind: 'boolean', default: false, help: 'In a dry run, return the pinned output (or a stub) instead of calling the AI.' }
for (const [type, spec] of Object.entries(AI_NODES)) if (!spec.channel) AI_NODES[type] = { ...spec, fields: [...spec.fields, SKIP_AI] }
for (const [type, replacedBy] of Object.entries(RETIRED)) AI_NODES[type] = { ...AI_NODES[type], deprecated: { replacedBy } }
