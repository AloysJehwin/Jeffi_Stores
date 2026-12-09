import type { NodeSpec } from './types'

/** The exits of a Parallel node: its branch names, in order (two to five; "a" and "b" until named). */
export const parallelPorts = (config: Record<string, unknown>): string[] => {
  const names = Array.isArray(config.branches) ? (config.branches as unknown[]).filter((v): v is string => typeof v === 'string' && v.trim() !== '').map(v => v.trim()) : []
  const unique = [...new Set(names)]
  return unique.length ? unique : ['a', 'b']
}

export const PARALLEL_NODES: Record<string, NodeSpec> = {
  'flow.parallel': {
    label: 'Do at once',
    app: 'Core',
    icon: 'columns',
    category: 'flow',
    description: 'Starts every connected exit as its own branch. Each branch must end at the Merge that closes this step (or at an End), and no connection may cross from one branch to another.',
    ports: parallelPorts,
    fields: [{ key: 'branches', label: 'Branches', kind: 'labels', required: true, default: ['a', 'b'], help: 'Two to five names; each is an exit. Connect every exit.' }],
    outputs: [{ key: 'branches', help: 'The exits that were started.' }],
  },
  'flow.merge': {
    label: 'Merge',
    app: 'Core',
    icon: 'arrows-join',
    category: 'flow',
    description: 'Closes a "Do at once" step: waits for all of its branches, for the first one, or for a number of them. The others are cancelled and any wait they hold is closed.',
    ports: ['out', 'timeout'],
    fields: [
      {
        key: 'mode',
        label: 'Wait for',
        kind: 'select',
        required: true,
        default: 'all',
        options: [
          { value: 'all', label: 'all branches' },
          { value: 'first', label: 'the first branch' },
          { value: 'n', label: 'a number of branches' },
        ],
      },
      { key: 'count', label: 'How many', kind: 'number', default: 2, help: 'Used for "a number of branches".' },
      { key: 'timeoutMinutes', label: 'Give up after (minutes)', kind: 'minutes', default: 0, help: 'Counted from when the branches started. 0 waits for ever. On time out the run leaves by "timeout" with what has arrived.' },
    ],
    outputs: [{ key: 'branches.<exit>', help: 'The last output of each branch that arrived, by exit name.' }],
  },
}
