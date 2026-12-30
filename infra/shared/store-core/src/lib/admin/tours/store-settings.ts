import type { AdminTour } from './types'

export const siteBuilderTour: AdminTour = {
  id: 'siteBuilder',
  match: '/admin/settings/site-builder',
  version: 1,
  scope: 'settings:write',
  steps: [
    { title: 'siteBuilder.1.title', body: 'siteBuilder.1.body' },
    { target: 'siteBuilder.newDraft', title: 'siteBuilder.2.title', body: 'siteBuilder.2.body', placement: 'bottom' },
    { target: 'siteBuilder.pages', title: 'siteBuilder.3.title', body: 'siteBuilder.3.body', placement: 'bottom' },
    { target: 'siteBuilder.blocks', title: 'siteBuilder.4.title', body: 'siteBuilder.4.body', placement: 'right', mobile: false },
    { target: 'siteBuilder.preview', title: 'siteBuilder.5.title', body: 'siteBuilder.5.body', placement: 'left', mobile: false },
    { target: 'siteBuilder.publish', title: 'siteBuilder.6.title', body: 'siteBuilder.6.body', placement: 'bottom' },
  ],
}

export const siteControlsTour: AdminTour = {
  id: 'siteControls',
  match: '/admin/settings/site-controls',
  version: 1,
  scope: 'settings:write',
  steps: [
    { title: 'siteControls.1.title', body: 'siteControls.1.body' },
    { target: 'siteControls.tabs', title: 'siteControls.2.title', body: 'siteControls.2.body', placement: 'bottom' },
    { target: 'siteControls.panel', title: 'siteControls.3.title', body: 'siteControls.3.body', placement: 'top' },
  ],
}

export const productControlsTour: AdminTour = {
  id: 'productControls',
  match: '/admin/controls',
  version: 1,
  scope: 'controls:read',
  steps: [
    { title: 'productControls.1.title', body: 'productControls.1.body' },
    { target: 'controls.filter', title: 'productControls.2.title', body: 'productControls.2.body', placement: 'bottom' },
    { target: 'controls.select', title: 'productControls.3.title', body: 'productControls.3.body', placement: 'top' },
    { target: 'controls.operation', title: 'productControls.4.title', body: 'productControls.4.body', placement: 'top' },
    { target: 'controls.apply', title: 'productControls.5.title', body: 'productControls.5.body', placement: 'top' },
    { target: 'controls.history', title: 'productControls.6.title', body: 'productControls.6.body', placement: 'top' },
  ],
}

export const teamHubTour: AdminTour = {
  id: 'teamHub',
  match: '/admin/team-hub',
  version: 1,
  scope: 'team_hub:read',
  steps: [
    { title: 'teamHub.1.title', body: 'teamHub.1.body' },
    { target: 'teamHub.tabs', title: 'teamHub.2.title', body: 'teamHub.2.body', placement: 'right' },
    { target: 'teamHub.newMessage', title: 'teamHub.3.title', body: 'teamHub.3.body', placement: 'bottom' },
    { target: 'teamHub.newGroup', title: 'teamHub.4.title', body: 'teamHub.4.body', placement: 'bottom' },
  ],
}

export const settingsHubTour: AdminTour = {
  id: 'settingsHub',
  match: '/admin/settings',
  version: 1,
  scope: 'settings:read',
  steps: [
    { title: 'settingsHub.1.title', body: 'settingsHub.1.body' },
    { target: 'settings.tabs', title: 'settingsHub.2.title', body: 'settingsHub.2.body', placement: 'bottom' },
    { target: 'settings.account', title: 'settingsHub.3.title', body: 'settingsHub.3.body', placement: 'bottom' },
    { target: 'settings.security', title: 'settingsHub.4.title', body: 'settingsHub.4.body', placement: 'top' },
  ],
}
