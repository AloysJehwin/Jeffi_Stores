import type { AdminTour } from './types'

export const agentTour: AdminTour = {
  id: 'agent',
  match: '/admin/agent',
  version: 1,
  scope: 'agent:read',
  steps: [
    { title: 'agent.1.title', body: 'agent.1.body' },
    { target: 'agent.tabs', title: 'agent.2.title', body: 'agent.2.body', placement: 'bottom' },
    { target: 'agent.history', title: 'agent.3.title', body: 'agent.3.body', placement: 'bottom' },
    { target: 'agent.newChat', title: 'agent.4.title', body: 'agent.4.body', placement: 'bottom' },
    { target: 'agent.chat', title: 'agent.5.title', body: 'agent.5.body', placement: 'top' },
  ],
}

export const agentLogsTour: AdminTour = {
  id: 'agentLogs',
  match: '/admin/agent/logs',
  version: 1,
  scope: 'agent:read',
  steps: [
    { title: 'agentLogs.1.title', body: 'agentLogs.1.body' },
    { target: 'agentLogs.filters', title: 'agentLogs.2.title', body: 'agentLogs.2.body', placement: 'bottom' },
    { target: 'agentLogs.list', title: 'agentLogs.3.title', body: 'agentLogs.3.body', placement: 'top' },
    { target: 'agentLogs.refresh', title: 'agentLogs.4.title', body: 'agentLogs.4.body', placement: 'bottom' },
  ],
}
