// The Team & access tab bar. Dev credentials is its own route: it is gated by its own area, not by Team & access.
export const TEAM_TABS = [
  { id: 'members', label: 'Members', href: '/team' },
  { id: 'access', label: 'Access', href: '/team?tab=access' },
  { id: 'activity', label: 'Activity', href: '/team?tab=activity' },
  { id: 'grants', label: 'Cloud access', href: '/team?tab=grants' },
  { id: 'dev-credentials', label: 'Dev credentials', href: '/team/dev-credentials' },
  { id: 'roles', label: 'Roles', href: '/team?tab=roles' },
  { id: 'connectors', label: 'Connectors', href: '/team?tab=connectors' },
  { id: 'slack', label: 'Slack', href: '/team?tab=slack' },
  { id: 'sign-in', label: 'Sign-in policy', href: '/team?tab=sign-in' },
] as const

export type TeamTab = (typeof TEAM_TABS)[number]['id']
