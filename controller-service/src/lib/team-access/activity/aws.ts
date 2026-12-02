import { listEnv } from '../connectors/types'
import { teamAwsCredentials } from '../connectors/aws'
import { signV4 } from './sigv4'
import { getCursor, grantMembers } from './store'
import { FIRST_RUN_MS, OVERLAP_MS, trimError, type ActivityEvent, type FetchResult, type SourceResult } from './types'

// CloudTrail LookupEvents (management events, 90 days) per member IAM user and region. CloudTrail allows 2 calls a
// second per region, so calls are spaced out. There is no CloudTrail SDK client here: requests are signed with sigv4.ts.

const PAGES = 5
let gapMs = 550
let lastCall = 0
export function _setAwsGap(ms: number) {
  gapMs = ms
  lastCall = 0
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function pace() {
  const wait = lastCall + gapMs - Date.now()
  if (wait > 0) await sleep(wait)
  lastCall = Date.now()
}

export const awsActivityRegions = () => listEnv('TEAM_AWS_ACTIVITY_REGIONS', 'us-east-1').filter(r => /^[a-z]{2}(-[a-z]+)+-\d$/.test(r))

const str = (v: unknown) => (typeof v === 'string' ? v : '')

export async function fetchAwsActivity(): Promise<FetchResult> {
  const members = await grantMembers('aws', 'userName')
  const sources: SourceResult[] = []
  const events: ActivityEvent[] = []
  if (!members.size) return { sources, events }
  // One credential for the run (it lasts an hour): the provider would otherwise assume the role on every call.
  const credentials = await teamAwsCredentials()()
  const end = new Date()

  for (const region of awsActivityRegions()) {
    for (const [userName, userId] of members) {
      const source = `${region}:${userName}`
      try {
        const cursor = await getCursor('aws', source)
        const start = cursor ? new Date(cursor.getTime() - OVERLAP_MS) : new Date(end.getTime() - FIRST_RUN_MS)
        let token: string | undefined
        let newest = 0
        let kept = 0
        for (let page = 0; page < PAGES; page++) {
          const body = JSON.stringify({
            LookupAttributes: [{ AttributeKey: 'Username', AttributeValue: userName }],
            StartTime: Math.floor(start.getTime() / 1000),
            EndTime: Math.floor(end.getTime() / 1000),
            MaxResults: 50,
            ...(token ? { NextToken: token } : {}),
          })
          const url = `https://cloudtrail.${region}.amazonaws.com/`
          const headers = signV4({
            method: 'POST',
            url,
            headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'com.amazonaws.cloudtrail.v20131101.CloudTrail_20131101.LookupEvents' },
            body,
            region,
            service: 'cloudtrail',
            credentials,
          })
          await pace()
          const res = await fetch(url, { method: 'POST', headers, body })
          const data: any = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(`CloudTrail ${region} failed (${res.status}): ${str(data?.message ?? data?.Message ?? data?.__type).slice(0, 200) || 'no message'}`)
          for (const e of Array.isArray(data?.Events) ? data.Events : []) {
            const t = typeof e.EventTime === 'number' ? e.EventTime * 1000 : Date.parse(str(e.EventTime))
            if (!Number.isFinite(t) || !str(e.EventId)) continue
            if (t > newest) newest = t
            let ct: any = {}
            try {
              ct = JSON.parse(str(e.CloudTrailEvent))
            } catch {}
            const name = str(e.EventName) || 'Event'
            const svc = str(e.EventSource).replace(/\.amazonaws\.com$/, '')
            const failure = str(ct.errorCode)
            events.push({
              userId,
              system: 'aws',
              externalId: `aws:${e.EventId}`,
              occurredAt: new Date(t).toISOString(),
              actor: str(e.Username) || userName,
              action: name,
              target: str(e.Resources?.[0]?.ResourceName) || null,
              summary: `${name}${svc ? ` (${svc})` : ''}${failure ? ` failed: ${failure}` : ''}`,
              sourceIp: str(ct.sourceIPAddress) || null,
              details: { service: svc, region, readOnly: typeof ct.readOnly === 'boolean' ? ct.readOnly : null, errorCode: failure || null },
            })
            kept++
          }
          token = str(data?.NextToken) || undefined
          if (!token) break
        }
        sources.push({ system: 'aws', source, lastEventAt: newest ? new Date(newest).toISOString() : null, error: null, events: kept })
      } catch (err) {
        sources.push({ system: 'aws', source, lastEventAt: null, error: trimError(err), events: 0 })
      }
    }
  }
  return { sources, events }
}
