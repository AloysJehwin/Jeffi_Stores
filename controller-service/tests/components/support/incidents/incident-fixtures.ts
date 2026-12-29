import type { Incident, IncidentDetailResponse, IncidentEvent, IncidentReport, OwnerIncident, ReportMedia } from '@controller/lib/owner-support/incidents/types'

// Made-up incidents for the incident tests.

export const NOW = '2026-12-29T10:00:00.000Z'
export const IID = '11111111-1111-4111-8111-111111111111'

export const incident = (o: Partial<Incident> = {}): Incident => ({
  id: IID, number: 7, title: 'Checkout fails', area: 'checkout', detail: null, severity: 'major', status: 'investigating', ownerId: null, ownerName: null,
  reports: 1, untold: 1, firstReportedAt: NOW, answeredAt: NOW, fixedAt: null, closedAt: null, notifiedAt: null, createdAt: NOW, updatedAt: NOW, ...o,
})

export const media = (o: Partial<ReportMedia> = {}): ReportMedia => ({
  kind: 'image', mime: 'image/jpeg', name: 'screen.jpg', size: 2048, source: 'team', conversationId: 'w1', messageId: 'tm1', ...o,
})

export const report = (o: Partial<IncidentReport> = {}): IncidentReport => ({
  id: 'r1', source: 'owner', conversationId: 'c1', reporter: 'o:o1', ownerId: 'o1', tenantId: 't1', name: 'Test Owner', store: 'Test Store', channel: 'chat',
  excerpt: 'The checkout page shows an error', media: [], reportedAt: NOW, notify: null, ...o,
})

export const event = (o: Partial<IncidentEvent> = {}): IncidentEvent => ({
  id: 'e1', kind: 'opened', body: 'Checkout fails', from: null, to: 'major', file: null, actorName: 'Test Member', byOwner: false, at: NOW, ...o,
})

export const detail = (o: Partial<IncidentDetailResponse> = {}): IncidentDetailResponse => ({ incident: incident(), reports: [report()], events: [event()], ...o })

export const ownerIncident = (o: Partial<OwnerIncident> = {}): OwnerIncident => ({
  id: IID, number: 7, title: 'Checkout fails', area: 'checkout', status: 'investigating', reportedAt: NOW, fixedAt: null, excerpt: 'The checkout page shows an error', additions: [], ...o,
})
