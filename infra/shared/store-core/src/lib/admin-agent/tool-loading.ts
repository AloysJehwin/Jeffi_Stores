// What the model sees of its tools. Every description sent is paid for on each fresh conversation, so only the everyday
// ones are; the others are listed by name in find_tools, which loads them for the rest of the conversation.
import type { AiChatMessage, AiToolDef } from '@/lib/shared/ai-client'

export const FIND_TOOLS = 'find_tools'
/** Fewer characters than this left to load later are simply loaded. */
const WORTH_DEFERRING = 3000
const MAX_NAMES = 20

export interface ToolPlan {
  defs: AiToolDef[]
  /** Known to the model by name only, until it asks for them. */
  deferred: ReadonlyMap<string, AiToolDef>
}

const size = (d: AiToolDef) => d.function.description.length + JSON.stringify(d.function.parameters).length

export function planTools(
  all: AiToolDef[],
  opts: { loaded: ReadonlySet<string>; areaOf?: (name: string) => string; notes?: Readonly<Record<string, string>> }
): ToolPlan {
  const noted = all.map(d => {
    const note = opts.notes?.[d.function.name]
    return note ? { ...d, function: { ...d.function, description: `${d.function.description}\n${note}` } } : d
  })
  const later = noted.filter(d => !opts.loaded.has(d.function.name))
  if (later.reduce((n, d) => n + size(d), 0) < WORTH_DEFERRING) return { defs: noted, deferred: new Map() }
  const areas = new Map<string, string[]>()
  for (const d of later) {
    const area = opts.areaOf?.(d.function.name) ?? 'other'
    areas.set(area, [...(areas.get(area) ?? []), d.function.name])
  }
  const index = [...areas].map(([a, names]) => `- ${a}: ${names.join(', ')}`).join('\n')
  return {
    defs: [
      ...noted.filter(d => opts.loaded.has(d.function.name)),
      {
        type: 'function',
        function: {
          name: FIND_TOOLS,
          description:
            'Loads more of your tools. The tools below are yours too, but only their names are here: load every one the task needs in a single call, then call them in your next step. ' +
            `They stay loaded for this conversation. Don't mention loading to the admin, and never say you can't do something that one of these does.\n${index}`,
          parameters: {
            type: 'object',
            properties: { names: { type: 'array', items: { type: 'string' }, description: 'Exact tool names from the list.' } },
            required: ['names'],
          },
        },
      },
      ...later.map(d => ({ ...d, deferred: true })),
    ],
    deferred: new Map(later.map(d => [d.function.name, d])),
  }
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2)

/** The deferred tools a find_tools call asks for; a name that isn't one gets its closest. */
export function foundTools(input: Record<string, unknown>, deferred: ToolPlan['deferred']): string[] {
  const asked = (Array.isArray(input.names) ? input.names : [input.names]).filter((n): n is string => typeof n === 'string').slice(0, MAX_NAMES)
  const out = new Set<string>()
  for (const name of asked) {
    if (deferred.has(name)) {
      out.add(name)
      continue
    }
    const want = words(name)
    const close = [...deferred.keys()]
      .map(n => ({ n, hits: words(n).filter(w => want.includes(w)).length }))
      .filter(x => x.hits)
      .sort((a, b) => b.hits - a.hits)
    for (const c of close.slice(0, 3)) out.add(c.n)
  }
  return [...out]
}

/** The answer to a find_tools call. */
export const loadedMessage = (id: string, names: string[]): AiChatMessage => ({
  role: 'tool',
  tool_call_id: id,
  content: names.length ? `Loaded: ${names.join(', ')}. Call them now.` : 'No such tool. Use the exact names from the list.',
  ...(names.length ? { toolReferences: names } : {}),
})

/** A find_tools call and its answer, for earlier turns that used tools which aren't loaded at the start. */
export const loadedEarlier = (id: string, names: string[]): AiChatMessage[] => [
  { role: 'assistant', content: '', tool_calls: [{ id, function: { name: FIND_TOOLS, arguments: { names } } }] },
  loadedMessage(id, names),
]
