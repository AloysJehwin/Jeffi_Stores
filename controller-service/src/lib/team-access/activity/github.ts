import { githubReader } from '../connectors/github'
import { getCursor, githubMembers } from './store'
import { FIRST_RUN_MS, OVERLAP_MS, trimError, type ActivityEvent, type FetchResult, type SourceResult } from './types'

// The repository events API for the org's public repos and the root repo, matched to members by actor.login. Never the
// user-wide feed (that would be their activity anywhere on GitHub).

const PAGES = 3

type Get = (path: string) => Promise<{ status: number; data: any }>

const word = (s: unknown) => (typeof s === 'string' ? s : '')

/** action, summary and a small details object for one repo event; no commit bodies. */
export function describeGithubEvent(e: any): { action: string; summary: string; details: Record<string, unknown> } {
  const p = e.payload ?? {}
  const type = word(e.type) || 'Event'
  const branch = word(p.ref).replace(/^refs\/heads\//, '')
  const details: Record<string, unknown> = { type, repo: e.repo?.name ?? null }
  let action = type
  let summary = `${type.replace(/Event$/, '')} in ${e.repo?.name ?? 'a repository'}`
  const num = p.pull_request?.number ?? p.issue?.number ?? p.number
  if (num != null) details.number = num
  if (p.ref) details.ref = p.ref
  if (p.action) action = `${type}.${p.action}`
  switch (type) {
    case 'PushEvent': {
      const n = typeof p.size === 'number' ? p.size : Array.isArray(p.commits) ? p.commits.length : 0
      summary = `Pushed ${n} commit${n === 1 ? '' : 's'} to ${branch || 'a branch'}`
      break
    }
    case 'PullRequestEvent': {
      const verb = p.action === 'closed' && p.pull_request?.merged ? 'merged' : word(p.action) || 'updated'
      if (verb === 'merged') action = `${type}.merged`
      summary = `${verb[0].toUpperCase()}${verb.slice(1)} pull request #${num ?? '?'}`
      break
    }
    case 'PullRequestReviewEvent':
      summary = `Reviewed pull request #${num ?? '?'}${p.review?.state ? ` (${word(p.review.state).toLowerCase().replace(/_/g, ' ')})` : ''}`
      break
    case 'PullRequestReviewCommentEvent':
      summary = `Commented on a review of pull request #${num ?? '?'}`
      break
    case 'IssuesEvent': {
      const verb = word(p.action) || 'updated'
      summary = `${verb[0].toUpperCase()}${verb.slice(1)} issue #${num ?? '?'}`
      break
    }
    case 'IssueCommentEvent':
      summary = `Commented on #${num ?? '?'}`
      break
    case 'CreateEvent':
    case 'DeleteEvent': {
      const kind = word(p.ref_type) || 'ref'
      summary = `${type === 'CreateEvent' ? 'Created' : 'Deleted'} ${kind}${p.ref ? ` ${p.ref}` : ''}`
      break
    }
    case 'ReleaseEvent':
      summary = `${word(p.action) === 'published' ? 'Published' : 'Updated'} release ${word(p.release?.tag_name)}`.trim()
      break
  }
  return { action, summary, details }
}

async function fetchRepo(get: Get, repo: string, members: Map<string, string>, since: Date | null): Promise<{ events: ActivityEvent[]; newest: string | null }> {
  const events: ActivityEvent[] = []
  let newest: string | null = null
  for (let page = 1; page <= PAGES; page++) {
    const { data } = await get(`/repos/${repo}/events?per_page=100&page=${page}`)
    const list: any[] = Array.isArray(data) ? data : []
    for (const e of list) {
      const at = word(e.created_at)
      if (!at || Number.isNaN(Date.parse(at))) continue
      if (!newest || at > newest) newest = at
      if (since && new Date(at) < since) continue
      const login = word(e.actor?.login).toLowerCase()
      const userId = members.get(login)
      if (!userId || e.id == null) continue
      const d = describeGithubEvent(e)
      events.push({ userId, system: 'github', externalId: `gh:${e.id}`, occurredAt: new Date(at).toISOString(), actor: e.actor.login, action: d.action, target: repo, summary: d.summary, sourceIp: null, details: d.details })
    }
    const oldest = list.length ? word(list[list.length - 1].created_at) : ''
    if (list.length < 100 || (since && oldest && new Date(oldest) < since)) break
  }
  return { events, newest: newest ? new Date(newest).toISOString() : null }
}

export async function fetchGithubActivity(): Promise<FetchResult> {
  const members = await githubMembers()
  const sources: SourceResult[] = []
  const events: ActivityEvent[] = []
  if (!members.size) return { sources, events }
  const gh = await githubReader()

  const jobs: { repo: string; get: Get }[] = []
  const errors: SourceResult[] = []
  if (gh.org && gh.orgGet) {
    try {
      for (let page = 1; page <= PAGES; page++) {
        const { data } = await gh.orgGet(`/orgs/${gh.org}/repos?type=public&per_page=100&page=${page}`)
        const list: any[] = Array.isArray(data) ? data : []
        for (const r of list) if (word(r.full_name)) jobs.push({ repo: r.full_name, get: gh.orgGet })
        if (list.length < 100) break
      }
    } catch (err) {
      errors.push({ system: 'github', source: `org:${gh.org}`, lastEventAt: null, error: trimError(err), events: 0 })
    }
  }
  if (gh.root && gh.rootGet && !jobs.some(j => j.repo.toLowerCase() === gh.root!.toLowerCase())) jobs.push({ repo: gh.root, get: gh.rootGet })

  for (const { repo, get } of jobs) {
    try {
      const cursor = await getCursor('github', repo)
      const since = cursor ? new Date(cursor.getTime() - OVERLAP_MS) : new Date(Date.now() - FIRST_RUN_MS)
      const r = await fetchRepo(get, repo, members, since)
      events.push(...r.events)
      sources.push({ system: 'github', source: repo, lastEventAt: r.newest, error: null, events: r.events.length })
    } catch (err) {
      sources.push({ system: 'github', source: repo, lastEventAt: null, error: trimError(err), events: 0 })
    }
  }
  return { sources: [...errors, ...sources], events }
}
