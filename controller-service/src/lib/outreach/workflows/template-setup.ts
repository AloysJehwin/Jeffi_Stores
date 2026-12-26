import { TOOL_NAMES } from '../agent/catalog'
import { contactProgram } from '../agent/jobs'
import { BUILTIN_SKILLS } from '../agent/skill/builtin'
import { createSkill } from '../agent/skill/store'
import { nodeSpec, refKind, visibleFields } from './node-manifest'
import { fromPortable, loadRefMaps, type RefMaps } from './portable'
import { listSecretNames } from './secrets'
import { cleanSettings, insertDraft, WorkflowError, type DraftRev, type WorkflowOrg } from './store'
import { getWorkflowTemplate, type RequirementKind, type TemplateFile, type TemplateRequirement } from './templates'
import { reqKey, type SetupChoices } from './template-match'
import { validateGraph } from './validate'
import type { GraphValidation, WorkflowActor, WorkflowEdge, WorkflowGraph, WorkflowNode, WorkflowRowFull } from './types'

// Creating a workflow from a template through the setup step: every requirement is matched to something here, replaced
// by the user's pick, created from the agent library, or explicitly left. Nothing is created while one is unresolved.

export interface Unconfigured {
  nodeId: string
  kind: RequirementKind
  name: string
}

export interface AppliedTemplate {
  graph: WorkflowGraph
  unresolved: TemplateRequirement[]
  unconfigured: Unconfigured[]
}

export const NEEDS_SETUP = ' (needs setup)'

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** The library entry an agent requirement can be created from, if the code has one. */
export const libraryAgentSlugs = (): string[] => BUILTIN_SKILLS.map(b => b.slug)

/**
 * Pure: rewrites the file's graph with the user's choices. Agents, lists and workflows come out as slugs and names
 * (fromPortable turns them into ids); a left requirement is emptied and its steps are labelled.
 * `creatable` are the agent slugs that will be created from the library before the draft is saved.
 */
export function applyChoices(file: TemplateFile, choices: SetupChoices, maps: RefMaps, secrets: readonly string[], creatable: ReadonlySet<string> = new Set()): AppliedTemplate {
  const unresolved: TemplateRequirement[] = []
  const replace = new Map<string, string>()
  const left = new Set<string>()
  for (const r of file.template.requirements) {
    const key = reqKey(r)
    const c = choices[key] ?? {}
    let to: string | undefined
    if (c.leave) left.add(key)
    else if (r.kind === 'agent') {
      if (c.create) to = maps.agentIdBySlug.has(r.name) || creatable.has(r.name) ? r.name : undefined
      else if (c.use) to = maps.agentSlugById.get(c.use)
      else if (maps.agentIdBySlug.has(r.name)) to = r.name
    } else if (r.kind === 'list') {
      if (c.use) to = maps.listNameById.get(c.use)
      else if (maps.listIdByName.has(r.name)) to = r.name
    } else if (r.kind === 'workflow') {
      if (c.use) to = maps.workflowSlugById.get(c.use)
      else if (maps.workflowIdBySlug.has(r.name)) to = r.name
    } else if (r.kind === 'secret') {
      if (secrets.includes(r.name)) to = r.name
    } else if (str(c.use)) to = str(c.use).slice(0, 120)
    if (to !== undefined) replace.set(key, to)
    else if (!c.leave) unresolved.push(r)
  }

  const unconfigured: Unconfigured[] = []
  const mark = (n: WorkflowNode, kind: RequirementKind, name: string) => {
    if (!unconfigured.some(u => u.nodeId === n.id && u.kind === kind && u.name === name)) unconfigured.push({ nodeId: n.id, kind, name })
    if (!(n.label ?? '').endsWith(NEEDS_SETUP)) n.label = `${(n.label ?? n.type).slice(0, 80 - NEEDS_SETUP.length)}${NEEDS_SETUP}`
  }
  const renamed = new Map<string, Map<string, string>>()
  const nodes = (JSON.parse(JSON.stringify(file.workflow.graph.nodes)) as WorkflowNode[]).map(n => {
    const config = n.config ?? {}
    const kindOf: Record<string, RequirementKind> = { skill: 'agent', agents: 'agent', list: 'list', workflow: 'workflow', workflows: 'workflow', template: 'whatsapp_template', sms_template: 'sms_template' }
    const spec = nodeSpec(n.type)
    for (const f of spec ? visibleFields(spec, config) : []) {
      const kind = kindOf[refKind(f)]
      if (!kind) continue
      const v = config[f.key]
      const fix = (name: string): string | null => {
        const key = `${kind}:${name}`
        if (left.has(key)) {
          // A workflow the step does without (a call's "When they call back") may stay empty: nothing waits there.
          if (f.required || kind !== 'workflow') mark(n, kind, name)
          return null
        }
        return replace.get(key) ?? name
      }
      if ((f.kind === 'agents' || f.kind === 'workflows') && Array.isArray(v)) {
        const out: string[] = []
        for (const a of v) {
          const name = str(a)
          const to = name ? fix(name) : null
          if (to && !out.includes(to)) out.push(to)
          if (to && to !== name && f.kind === 'agents') renamed.set(n.id, (renamed.get(n.id) ?? new Map()).set(name, to))
        }
        config[f.key] = out
      } else if (str(v)) config[f.key] = fix(str(v)) ?? ''
    }
    n.config = config
    return n
  })
  for (const r of file.template.requirements) {
    if (r.kind !== 'secret' || !left.has(reqKey(r))) continue
    for (const n of nodes) if (JSON.stringify(n.config).includes(`secrets.${r.name}`)) mark(n, 'secret', r.name)
  }
  const edges: WorkflowEdge[] = file.workflow.graph.edges.map(e => ({ ...e, fromPort: renamed.get(e.from)?.get(e.fromPort) ?? e.fromPort }))
  // The template's builders (Showcase agent and the like) come along; a "leave" marks nodes, it removes none.
  const groups = (file.workflow.graph.groups ?? []).map(g => ({ ...g, nodes: [...g.nodes] }))
  return { graph: { nodes, edges, ...(groups.length ? { groups } : {}) }, unresolved, unconfigured }
}

export interface FromTemplateResult {
  workflow: WorkflowRowFull & DraftRev & WorkflowOrg
  validation: GraphValidation
  unconfigured: Unconfigured[]
}

export class TemplateUnresolved extends WorkflowError {
  constructor(public unresolved: TemplateRequirement[]) {
    super(`Not set up yet: ${unresolved.map(u => u.name).join(', ').slice(0, 200)}`, 422)
    this.name = 'TemplateUnresolved'
  }
}

export async function createFromTemplate(input: { key: string; name?: string; choices?: SetupChoices }, actor: WorkflowActor): Promise<FromTemplateResult> {
  const template = getWorkflowTemplate(input.key)
  if (!template) throw new WorkflowError('Unknown template', 404)
  const file = template.file
  const choices = input.choices ?? {}
  const maps = await loadRefMaps()
  const secrets = listSecretNames()
  const library = new Set(libraryAgentSlugs())

  // Check first, so nothing is created for a setup that cannot finish.
  const dry = applyChoices(file, choices, maps, secrets, library)
  if (dry.unresolved.length) throw new TemplateUnresolved(dry.unresolved)

  for (const r of file.template.requirements) {
    if (r.kind !== 'agent' || !choices[reqKey(r)]?.create || maps.agentIdBySlug.has(r.name)) continue
    const entry = BUILTIN_SKILLS.find(b => b.slug === r.name)
    if (!entry) throw new TemplateUnresolved([r])
    const made = await createSkill({ tenantId: null, program: contactProgram(entry.audience), content: entry.content, actor })
    maps.agentIdBySlug.set(r.name, made.skill.id)
    maps.agentSlugById.set(made.skill.id, r.name)
  }

  const applied = applyChoices(file, choices, maps, secrets)
  const { graph, unresolved } = fromPortable(applied.graph, maps)
  // fromPortable also flags what a "leave" emptied; those were marked above and are not a failure.
  const stray = unresolved.filter(u => !applied.unconfigured.some(x => x.nodeId === u.nodeId))
  if (stray.length) throw new WorkflowError(`Not found here: ${stray.map(s => s.name).join(', ').slice(0, 200)}`, 422)

  const name = (input.name ?? '').trim() || file.workflow.name
  const workflow = await insertDraft(
    { name, description: file.workflow.description ? file.workflow.description.slice(0, 500) : null, graph, settings: cleanSettings(file.workflow.settings) },
    actor,
    { template: template.key }
  )
  return { workflow: workflow as FromTemplateResult['workflow'], validation: validateGraph(graph, { toolNames: TOOL_NAMES }), unconfigured: applied.unconfigured }
}
