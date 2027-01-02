// Words several Team & access files share, translated at render. No 'use client': server and client code both read it.
import { TEAM_TABS, type TeamTab } from './tabs'

/** The controller.console translator, as helpers outside components take it. */
export type Translate = { (key: string, values?: Record<string, string | number>): string; has(key: string): boolean }

const TAB_KEY: Record<TeamTab, string> = {
  members: 'team.tabs.members',
  access: 'team.tabs.access',
  activity: 'team.tabs.activity',
  grants: 'team.tabs.grants',
  'dev-credentials': 'team.tabs.devCredentials',
  roles: 'team.tabs.roles',
  connectors: 'team.tabs.connectors',
  slack: 'team.tabs.slack',
  'sign-in': 'team.tabs.signIn',
}

// i18n-keys: controller.console.team.tabs.*
export const teamTabs = (t: Translate) => TEAM_TABS.map(tab => ({ ...tab, label: t(TAB_KEY[tab.id]) }))

// i18n-keys: controller.console.roles.*
export const roleName = (t: Translate, role: string, fallback: string = role) => (t.has(`roles.${role}`) ? t(`roles.${role}`) : fallback)

/** Targets are ids, except the root repo, which lib words as `<owner/name> (collaborator)`. */
export const targetName = (t: Translate, id: string, label: string = id) => (id.startsWith('repo:') ? t('team.collaboratorTarget', { repo: id.slice(5) }) : label)
