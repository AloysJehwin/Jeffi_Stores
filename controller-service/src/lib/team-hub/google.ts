import { controllerBaseUrl } from '@/lib/controller-auth/emails'
import { teamRedirectUri } from '@/lib/google/oauth'
import { CONTROLLER_TEAM_SCOPE } from './scope'

// Signed-state owner in place of a tenant id: the controller is not a store.
export const CONTROLLER_STATE_OWNER = 'controller'

/** Registered with Google next to the stores' callback; lands on controller.<root>. */
export const controllerRedirectUri = () => teamRedirectUri(CONTROLLER_TEAM_SCOPE.oauthCallbackPath, controllerBaseUrl())

export const controllerTeamHubUrl = (tab?: string) => `${controllerBaseUrl()}${CONTROLLER_TEAM_SCOPE.pagePath}${tab ? `?tab=${tab}` : ''}`
