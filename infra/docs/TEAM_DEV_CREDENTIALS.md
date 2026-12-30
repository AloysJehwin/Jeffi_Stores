# Dev credentials: local secrets from the controller

A developer signs their terminal in to the controller; `infra/scripts/team-env.mjs` fetches the credentials their role
gets and starts a command with them in its environment. No value is written to the repo or a `.env` file, printed, or
shown in the controller. The controller lists names only.

Only development credentials can be handed out: the five `jeffi/*local` secrets and the `jeffi/dev/` namespace.
Their ids are fixed in code (`controller-service/src/lib/team-access/dev-credentials/sets.ts`); nothing a caller
sends can name another secret, so production secrets are out of reach.

**Off by default.** The broker answers 503 until the controller has `TEAM_DEV_CREDENTIALS=on` (see Switching it on).

## Commands

```bash
node infra/scripts/team-env.mjs login
```

```bash
node infra/scripts/team-env.mjs run -- npm run dev:storefront
```

A service with its own set, from its folder:

```bash
node ../infra/scripts/team-env.mjs run --set messaging -- node --import tsx --watch src/server.ts
```

| Command | What it does |
| --- | --- |
| `login` | signs this terminal in (approve it at `/cli/approve`) |
| `run -- <command>` | starts the command with the credentials in its environment; signs in first if needed |
| `status` | who this terminal is signed in as, and until when |
| `logout` | revokes the token and removes it from the keychain |
| `clean [--yes]` | lists, or deletes, `.env.local` files the old loader wrote |

| Flag | Meaning |
| --- | --- |
| `--set <name>` | `app` (default), `messaging`, `documents`, `public-api`, `mobile`; repeat or comma-separate |
| `--from aws` | read the `jeffi/*local` secrets with your own AWS sign-in (or `TEAM_ENV_FROM=aws`); controller-added credentials are not included |
| `--local` | use the controller on this machine (`certificate.localhost:3000`, the dev router) |
| `--api` / `--web` | another controller (or `TEAM_ENV_API` / `TEAM_ENV_WEB`); https only, except localhost |
| `--names` | also print the credential names (never values) |
| `--no-browser` | don't open the approval page |

| Set | Platform secret |
| --- | --- |
| `app` (controller, store, admin, business, showcase) | `jeffi/local` |
| `messaging` | `jeffi/messaging/local` |
| `documents` | `jeffi/documents/local` |
| `public-api` | `jeffi/public-api/local` |
| `mobile` | `jeffi/mobile/local` |

### What the command's environment holds

In order of precedence:

1. what is already set in your shell (the CLI lists the names it kept);
2. `.env.local.overrides` (the repo root's for `app`, then the current folder's): your own local settings;
3. the credentials, with a later `--set` winning over an earlier one.

`PATH`, `HOME`, `NODE_ENV`, `NODE_OPTIONS`, `LD_*`, `DYLD_*` and the like are never taken from a bundle. A command
started by `team-env` (it sets `JEFFI_TEAM_ENV`) can run `team-env` again without a second fetch.

`infra/deploy/load-secrets.mjs` no longer fetches or writes anything in development: without `team-env` it stops and says
how to start (`ALLOW_ENV_FALLBACK=true` carries on with no credentials). Production is unchanged.

## Signing a terminal in

1. `login` makes an Ed25519 key and prints a code. The page is `https://controller.jeffistores.in/cli/approve`.
2. The member signs in to the controller as usual, types the code, and sees the machine and the names it would get.
3. Approving needs a fresh step-up. A terminal on another network than the browser needs an extra tick.
4. The member gets an email notice. The terminal collects its token once.

A code lasts 10 minutes. A token lasts 12 hours and renews itself while used, to at most 7 days. Every call is signed
with the terminal's key, so a token copied without the key does nothing. Token and key are kept only in the OS
keychain (macOS `security`, Linux `secret-tool`; service `jeffi-team-env`). With neither, they live in the CLI's
memory and the next command signs in again. A terminal without a TTY, or CI, is never asked to sign in.

The terminal calls `certificate.<root>/api/dev-cli/*`, the host that asks for no client certificate.

## Who gets what

- A role needs the **Dev credentials** scope (`devcreds:read`). Built in: administrator, manager, developer. A role
  whose preset was edited needs the box ticked under Team & access, Roles.
- Each name also has a role list: administrator, manager and developer unless changed. Administrator is always on it.
- Changing who gets a name needs Team & access write.

## Adding, rotating, deleting

Team & access, **Dev credentials** (`/team/dev-credentials`), with `devcreds:write`:

- **Add:** pick the set, type the name (`CAPITALS_AND_DIGITS`) and the value once. The value is write-only.
- **Rotate:** replace the value of a name your role receives.
- **Delete:** only names added here, after confirming. A platform value of the same name applies again.
- Replacing a name that comes from a platform secret (an override) needs Team & access write.
- Names that change what a machine runs or where it sends traffic are refused (`NODE_OPTIONS`, `*_PROXY`, `GIT_*`,
  `AWS_ENDPOINT*`, ...).

The next `run` gets the change; a running process keeps what it started with.

An added value is stored at `jeffi/dev/<set>/<NAME>` in AWS Secrets Manager and `jeffi-dev-<set>-<NAME>` (underscores
as dashes) in Azure Key Vault. Both writes must succeed, so a controller without Key Vault cannot add. A delete is
recoverable (7 days in Secrets Manager, the vault's soft-delete period in Key Vault). Platform secrets are edited where
they always were (`infra/scripts/set-secret.sh`); this page can only override one.

## Revoking

- **Your own terminal:** `node infra/scripts/team-env.mjs logout`.
- **Any terminal:** Dev credentials page, Signed-in terminals, sign out (anyone's needs Team & access write).
- **A person:** suspending, removing, revoking their certificate or their access expiring signs out all their
  terminals; the reconcile loop catches anything missed.
- **A leaked value:** signing out stops further fetches, not what was already received. Rotate the value at its
  provider, then here.

## Audit

`controller_audit_log` records approvals, refusals, sign-outs, adds, rotations, deletes, role changes and every
bundle fetch (who, machine, IP, names; never values). A bundle whose audit entry cannot be written is not sent. Shown
under Team & access, Activity, **Dev creds**; the credential list shows who last received each name.

Tables (names and sign-ins only): `controller-service/database/platform-only/tables/team-dev-credentials.sql`.

## Switching it on

1. Release (applies the tables and the host rule for `/api/dev-cli`).
2. `bash infra/deploy/azure/irsa/aws-roles.sh --apply`: lets the controller read the five dev secrets and manage `jeffi/dev/*`.
3. Check the controller can write Azure Key Vault (set, delete, recover) and that the dev secrets are copied there:
   `bash infra/deploy/azure/kv-sync.sh --include-local --apply`.
4. `bash infra/scripts/team-access-secret.sh TEAM_DEV_CREDENTIALS=on --only prod`, then restart the controller.
5. Once everyone uses it, consider taking the `jeffi-developers` group's read of `jeffi/*local` away; until then
   `--from aws` still works and a revoked member who keeps AWS access can still read those secrets.

To try it on one machine: apply the tables to the local database, put `TEAM_DEV_CREDENTIALS=on` in
`.env.local.overrides`, start the local controller with `run --from aws -- npm run dev:controller`, then
`login --local`. Reading uses that machine's AWS sign-in; adding also needs Key Vault write access.

## Security notes

| Threat | What holds | What does not |
| --- | --- | --- |
| Stolen laptop | Token and key are only in the OS keychain; no `.env` file; sign the terminal out or suspend the member | Anything running as that user can ask the keychain for them; values already in running processes |
| Leaked token | Useless without the terminal's key; expires in hours | A leaked token **and** key work until revoked or expired |
| Phished sign-in code | The page names the machine, warns, checks the network, needs step-up, sends an email | A member who approves a code someone sent them |
| Malicious member | Gets only their role's names; every fetch is on record | They keep what they received. With `devcreds:write` they can rotate a name their role receives, or add one other developers' code will read (a URL, say) |
| Production | No path to production secrets | Development credentials that reach real providers are only as safe as their scope: keep them test-mode |

Locally the values are process environment. The same user (and root) can read them (`ps eww`, `/proc/<pid>/environ`),
child processes inherit them, crash dumps and debug logs can capture them, and Next.js inlines `NEXT_PUBLIC_*` values
into `.next`. Signed requests are accepted for two minutes either side; TLS is what stops a replay in that window.
