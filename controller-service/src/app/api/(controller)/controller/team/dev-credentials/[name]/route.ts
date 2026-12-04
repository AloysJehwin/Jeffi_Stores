import type { NextRequest } from 'next/server'
import { deleteCredential, setCredentialRoles } from '@controller/lib/team-access/dev-credentials/catalog'
import { devCredentialsEnabled } from '@controller/lib/team-access/dev-credentials/sets'
import { TeamError } from '@controller/lib/team-access/errors'
import { body, controllerRoute } from '@controller/lib/team-access/http'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ name: string }> }

const on = () => {
  if (!devCredentialsEnabled()) throw new TeamError(503, 'Dev credentials are not switched on for this controller.')
}

// ?set= names the credential set. Only credentials added through the controller can be deleted.
export async function DELETE(req: NextRequest, { params }: Params) {
  return controllerRoute(req, 'devcreds:write', async (s) => {
    on()
    return deleteCredential(s, req.nextUrl.searchParams.get('set'), (await params).name, req)
  })
}

// Who receives the credential: also needs Team & access write.
export async function PATCH(req: NextRequest, { params }: Params) {
  return controllerRoute(req, 'devcreds:write', async (s) => {
    on()
    const b = await body(req)
    return setCredentialRoles(s, { set: b.set, name: (await params).name, roles: b.roles }, req)
  })
}
