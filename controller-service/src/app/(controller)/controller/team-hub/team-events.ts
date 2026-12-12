import type { TeamEvents, TeamFrame, TeamStatus } from '@/components/team-hub/shared'

// One EventSource per tab on the controller's Team hub stream, shared by every component (browsers cap connections per host).
const STREAM = '/api/controller/team-hub/events'
let es: EventSource | null = null
const frames = new Set<(f: TeamFrame) => void>()
const statuses = new Set<(s: TeamStatus) => void>()

const emit = (s: TeamStatus) => statuses.forEach(fn => fn(s))

function connect() {
  if (es || typeof EventSource === 'undefined') return
  es = new EventSource(STREAM)
  es.onopen = () => emit('open')
  // The browser retries on its own; a closed source (a 401, say) is ours to reopen on the next subscriber.
  es.onerror = () => {
    emit('error')
    if (es?.readyState === EventSource.CLOSED) {
      es = null
      emit('closed')
    }
  }
  es.onmessage = e => {
    try {
      const f = JSON.parse(e.data) as TeamFrame
      if (f.kind === 'team') frames.forEach(fn => fn(f))
    } catch {
      /* ignore a malformed frame */
    }
  }
}

export const controllerTeamEvents: TeamEvents = (fn, onStatus) => {
  frames.add(fn)
  if (onStatus) statuses.add(onStatus)
  if (es?.readyState === EventSource.OPEN) onStatus?.('open')
  connect()
  return () => {
    frames.delete(fn)
    if (onStatus) statuses.delete(onStatus)
    if (frames.size === 0) {
      es?.close()
      es = null
    }
  }
}
