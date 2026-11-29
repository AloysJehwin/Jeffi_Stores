import { CONTROLLER_ROLES, ROLE_LABELS, ROLE_DESCRIPTIONS, CONTROLLER_AREAS, AREA_LABELS, hasControllerScope, type ControllerScope } from '@/lib/controller-auth/roles'

const access = (role: string, area: (typeof CONTROLLER_AREAS)[number]) =>
  hasControllerScope(role, `${area}:write` as ControllerScope) ? 'Read & write' : hasControllerScope(role, `${area}:read` as ControllerScope) ? 'Read' : '—'

const cellCls = (v: string) => (v === 'Read & write' ? 'text-foreground font-medium' : v === 'Read' ? 'text-foreground-muted' : 'text-foreground-muted opacity-60')

export default function RolesMatrix() {
  return (
    <div className="space-y-3">
      <p className="text-sm text-foreground-muted">
        Roles rank administrator &gt; manager &gt; developer / finance / support &gt; viewer. Higher roles manage lower ones. Bootstrap owners (CONTROLLER_OWNER_EMAILS) cannot be removed or demoted.
      </p>
      <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-default text-left align-top">
              <th className="px-3 py-2 text-xs font-medium text-foreground-muted">Area</th>
              {CONTROLLER_ROLES.map(r => (
                <th key={r} className="min-w-[9rem] px-3 py-2">
                  <div className="font-semibold text-foreground">{ROLE_LABELS[r]}</div>
                  <div className="mt-0.5 text-xs font-normal text-foreground-muted">{ROLE_DESCRIPTIONS[r]}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CONTROLLER_AREAS.map(a => (
              <tr key={a} className="border-t border-border-default">
                <td className="px-3 py-2 font-medium text-foreground">{AREA_LABELS[a]}</td>
                {CONTROLLER_ROLES.map(r => {
                  const v = access(r, a)
                  return (
                    <td key={r} data-testid={`cell-${a}-${r}`} className={`px-3 py-2 ${cellCls(v)}`}>
                      {v}
                    </td>
                  )
                })}
              </tr>
            ))}
            <tr className="border-t border-border-default">
              <td className="px-3 py-2 font-medium text-foreground">Approve cloud access</td>
              {CONTROLLER_ROLES.map(r => {
                const v = hasControllerScope(r, 'access:approve') ? 'Yes' : '—'
                return (
                  <td key={r} data-testid={`cell-approve-${r}`} className={`px-3 py-2 ${v === 'Yes' ? 'text-foreground font-medium' : 'text-foreground-muted opacity-60'}`}>
                    {v}
                  </td>
                )
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
