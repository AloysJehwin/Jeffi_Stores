import { listPeople } from './lookup'
import { getProject } from './projects'
import { listSprints } from './sprints'
import { OPEN, binder, cardsSql, pool, rows, textMatch, toCard } from './sql'
import type { BacklogPayload } from './types'

// The backlog: the active and planned sprints with every issue in them, then the open issues in no sprint, by rank.

export async function getBacklog(query: { project?: string | null; q?: string | null }): Promise<BacklogPayload> {
  const project = await getProject(query.project)
  const sprints = await listSprints(project.id, { states: ['active', 'planned'] })
  const params: unknown[] = []
  const bind = binder(params)
  const where = [`t.project_id = ${bind(project.id)}`]
  if (query.q?.trim()) where.push(textMatch(query.q, bind))
  const inSprint = `t.sprint_id = ANY(${bind(sprints.map(s => s.id))}::uuid[])`
  const [cards, people] = await Promise.all([
    rows(pool, cardsSql(`${where.join(' AND ')} AND (${inSprint} OR (t.sprint_id IS NULL AND ${OPEN}))`, 't.rank', 2000), params),
    listPeople(),
  ])
  const issues = cards.map(toCard)
  return {
    project,
    sprints: sprints.map(s => ({ ...s, issues: issues.filter(i => i.sprintId === s.id) })),
    backlog: issues.filter(i => !i.sprintId),
    people,
  }
}
