import type { JobRow } from './types'

/** Tells a workflow waiting on this job (an AI agent node) that it ended. Fire and forget; never throws. */
export function agentFinished(job: Pick<JobRow, 'id' | 'contact_id'>, status: string, outcome: string | null): void {
  void import('../workflows/engine').then(m => m.emitWorkflowEvent({ kind: 'agent.finished', subjectType: 'contact', subjectId: job.contact_id, data: { jobId: job.id, status, outcome }, dedupeKey: `agent:${job.id}:${status}` })).catch(() => {})
}
