import type { ControllerRole } from '@/lib/controller-auth/roles'

/** The controller member making a team change. */
export interface Actor {
  userId: string
  email: string
  role: ControllerRole
}

/** A refusal the API returns as { error } with this status. */
export class TeamError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}
