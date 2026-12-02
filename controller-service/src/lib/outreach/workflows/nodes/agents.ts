import { cancelJob, createJob } from '../../agent/jobs'
import { agentRefs, resolveAgent, type PickedAgent } from './agent-pick'
import { ask, asData, clip, DATA_RULE, parseJsonObject } from './ai-util'
import { actorOf, agentInputs, at, errText, minutesOf } from './shared'
import type { NodeContext, NodeExecutor } from './types'

/**
 * Supervisor: the gateway model reads the text and names the agent whose title and description fit best. The exit is the
 * agent's slug (as the picker stored it); an unclear answer, no usable agent or a gateway error goes to "none".
 */
export const agentRouter: NodeExecutor = {
  async execute(ctx) {
    const none = (reason: string, extra: Record<string, unknown> = {}) => ({ kind: 'next' as const, port: 'none', output: { skillId: null, agent: null, reason, ...extra } })
    const text = clip(ctx.config.text, 2000)
    const refs = agentRefs(ctx.config.agents)
    if (!text) return none('no_text')
    if (!refs.length) return none('no_agents')
    const found = (await Promise.all(refs.map(r => resolveAgent(r).catch(() => null)))).filter((a): a is PickedAgent => !!a && a.status === 'active')
    if (!found.length) return none('no_active_agents')
    const list = found.map(a => `- ${a.ref}: ${a.title}${a.description ? ` - ${clip(a.description, 240)}` : ''}`).join('\n')
    try {
      const answer = await ask({
        system: `You are a supervisor. Choose the one agent best suited to handle the customer's text.\nAgents:\n${list}\n${ctx.config.instruction ? `Rules: ${clip(ctx.config.instruction, 500)}\n` : ''}${DATA_RULE}\nAnswer with JSON only: {"agent":"<agent name from the list, or none>","reason":"<one short sentence>"}. Use "none" when no agent fits clearly.`,
        user: asData(text),
        maxTokens: 120,
        json: true,
      })
      const j = parseJsonObject(answer)
      const named = typeof j?.agent === 'string' ? j.agent.trim().toLowerCase() : ''
      const hit = found.find(a => a.ref.toLowerCase() === named)
      const reason = clip(j?.reason, 300)
      return hit ? { kind: 'next', port: hit.ref, output: { skillId: hit.id, agent: hit.ref, reason } } : none(reason || 'no_match')
    } catch (e) {
      return none('ai_unavailable', { error: errText(e) })
    }
  },
}

export interface TeamResult {
  skillId: string
  agent: string
  jobId: string | null
  status: string
  outcome: unknown
  error?: string
}

const jobSource = (ctx: NodeContext) => (ctx.run.source === 'test' ? ('test' as const) : ('api' as const))
const priorResults = (ctx: NodeContext): TeamResult[] => {
  const o = ctx.run.context.nodes[ctx.node.id] as { results?: unknown } | undefined
  return Array.isArray(o?.results) ? (o!.results as TeamResult[]) : []
}
const running = (r: TeamResult) => r.status === 'running'

/** done: every agent completed; partial: some did; failed: none did. */
export const teamPort = (results: TeamResult[]): 'done' | 'partial' | 'failed' => {
  const ok = results.filter(r => r.status === 'completed').length
  return ok === results.length && ok > 0 ? 'done' : ok > 0 ? 'partial' : 'failed'
}

/**
 * Several agents on one contact at once: one job per agent, like ai.agent. The run waits for every job's
 * agent.finished (each event is counted as it comes, see resume) or the timeout. The job runner works one job per phone
 * at a time, so the agents effectively take turns on a contact; the run still waits for all of them.
 */
export const agentTeam: NodeExecutor = {
  async execute(ctx) {
    const refs = agentRefs(ctx.config.agents, 5)
    const results: TeamResult[] = []
    for (const ref of refs) {
      const agent = await resolveAgent(ref).catch(() => null)
      if (!agent) {
        results.push({ skillId: '', agent: ref, jobId: null, status: 'missing', outcome: null, error: 'agent_not_found' })
        continue
      }
      let created: Awaited<ReturnType<typeof createJob>>
      try {
        created = await createJob({
          skillId: agent.id,
          inputs: agentInputs(agent.inputs, ctx),
          source: jobSource(ctx),
          sourceRef: `workflow:${ctx.run.id}:${ctx.node.id}:${ctx.run.steps}:${agent.id}`,
          actor: { id: null, label: actorOf(ctx) },
        })
      } catch (e) {
        results.push({ skillId: agent.id, agent: ref, jobId: null, status: 'failed', outcome: null, error: errText(e) })
        continue
      }
      if (!created.job) results.push({ skillId: agent.id, agent: ref, jobId: null, status: 'failed', outcome: null, error: created.errors.join('; ') || 'job_not_created' })
      else results.push({ skillId: agent.id, agent: ref, jobId: created.job.id, status: 'running', outcome: null })
    }
    const jobIds = results.filter(running).map(r => r.jobId as string)
    if (!jobIds.length) return { kind: 'next', port: 'failed', output: { results, error: refs.length ? 'no_jobs_started' : 'no_agents' } }
    return {
      kind: 'wait',
      wait: { event: 'agent.finished', match: { jobId: jobIds }, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 4320)).toISOString() },
      output: { results },
    }
  },
  async resume(ctx, event) {
    const results = priorResults(ctx).map(r => ({ ...r }))
    if (event === 'timeout') {
      for (const r of results.filter(running)) {
        if (r.jobId) await cancelJob(r.jobId, actorOf(ctx), 'workflow_timeout').catch(() => {})
        r.status = 'timeout'
      }
      return { port: teamPort(results), output: { results, timedOut: true } }
    }
    const jobId = String(event.data.jobId ?? '')
    const hit = results.find(r => running(r) && r.jobId === jobId)
    if (!hit) return { keepWaiting: true }
    hit.status = String(event.data.status ?? 'failed')
    hit.outcome = event.data.outcome ?? null
    const pending = results.filter(running)
    if (pending.length) return { keepWaiting: true, progress: { results }, match: { jobId: pending.map(r => r.jobId) } }
    return { port: teamPort(results), output: { results } }
  },
}
