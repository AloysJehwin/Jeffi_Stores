import { azureArmGet, azureResourceGroups, azureSubscriptionId } from '../connectors/azure'
import { getCursor, grantMembers } from './store'
import { FIRST_RUN_MS, OVERLAP_MS, trimError, type ActivityEvent, type FetchResult, type SourceResult } from './types'

// The Activity Log per granted resource group (writes and actions only). Its filter can't select a caller, so events
// are matched to members by the guest's object id from their grant.

const PAGES = 10
const OID = 'http://schemas.microsoft.com/identity/claims/objectidentifier'
const ARM = 'https://management.azure.com'

const str = (v: unknown) => (typeof v === 'string' ? v : '')

export async function fetchAzureActivity(): Promise<FetchResult> {
  const members = await grantMembers('azure', 'principalId')
  const sources: SourceResult[] = []
  const events: ActivityEvent[] = []
  const sub = azureSubscriptionId()
  if (!members.size || !sub) return { sources, events }
  const now = new Date()

  for (const rg of azureResourceGroups()) {
    const source = `rg:${rg}`
    try {
      const cursor = await getCursor('azure', source)
      const since = cursor ? new Date(cursor.getTime() - OVERLAP_MS) : new Date(now.getTime() - FIRST_RUN_MS)
      const filter = `eventTimestamp ge '${since.toISOString()}' and eventTimestamp le '${now.toISOString()}' and resourceGroupName eq '${rg}'`
      let url: string | null = `${ARM}/subscriptions/${sub}/providers/Microsoft.Insights/eventtypes/management/values?api-version=2015-04-01&$filter=${encodeURIComponent(filter)}`
      let newest: string | null = null
      let kept = 0
      for (let page = 0; url && page < PAGES; page++) {
        const data: any = await azureArmGet(url)
        for (const e of Array.isArray(data?.value) ? data.value : []) {
          const at = str(e.eventTimestamp)
          if (!at || Number.isNaN(Date.parse(at))) continue
          if (!newest || at > newest) newest = at
          const oid = str(e.claims?.[OID] ?? e.caller).toLowerCase()
          const userId = members.get(oid)
          if (!userId || !str(e.eventDataId)) continue
          const op = str(e.operationName?.value)
          const label = str(e.operationName?.localizedValue) || op
          const status = str(e.status?.localizedValue ?? e.status?.value)
          events.push({
            userId,
            system: 'azure',
            externalId: `az:${e.eventDataId}`,
            occurredAt: new Date(at).toISOString(),
            actor: str(e.caller) || oid,
            action: op || 'Azure activity',
            target: str(e.resourceId) || null,
            summary: status ? `${label} (${status})` : label,
            sourceIp: str(e.httpRequest?.clientIpAddress) || null,
            details: { operation: op, status: str(e.status?.value), resourceGroup: rg },
          })
          kept++
        }
        url = str(data?.nextLink) || null
      }
      sources.push({ system: 'azure', source, lastEventAt: newest ? new Date(newest).toISOString() : null, error: null, events: kept })
    } catch (err) {
      sources.push({ system: 'azure', source, lastEventAt: null, error: trimError(err), events: 0 })
    }
  }
  return { sources, events }
}
