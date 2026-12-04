export type ActivitySystem = 'github' | 'azure' | 'aws'
export const ACTIVITY_SYSTEMS: ActivitySystem[] = ['github', 'azure', 'aws']

/** What the Activity tab shows: the providers, and dev credential use (from the controller's audit log). */
export type ActivityView = ActivitySystem | 'devcreds'
export const ACTIVITY_VIEWS: ActivityView[] = [...ACTIVITY_SYSTEMS, 'devcreds']

export interface ActivityEvent {
  userId: string
  system: ActivitySystem
  /** The system's own id, prefixed (gh:, az:, aws:); with the system it is unique. */
  externalId: string
  /** ISO timestamp. */
  occurredAt: string
  actor: string
  action: string
  target: string | null
  summary: string
  sourceIp: string | null
  details: Record<string, unknown>
}

/** One source (a repo, a resource group, a region and IAM user) after a refresh. */
export interface SourceResult {
  system: ActivitySystem
  source: string
  /** Newest event seen at the source, null when it returned none. */
  lastEventAt: string | null
  error: string | null
  events: number
}

/** What a fetcher hands back: every source it tried, and the events by managed members. */
export interface FetchResult {
  sources: SourceResult[]
  events: ActivityEvent[]
}

/** Re-read this far back before the cursor, so events that landed late are not missed. */
export const OVERLAP_MS = 10 * 60 * 1000
/** First run reads this far back. */
export const FIRST_RUN_MS = 30 * 24 * 60 * 60 * 1000

export const trimError = (err: unknown) => String((err as Error)?.message ?? err ?? 'Unknown error').slice(0, 500)
