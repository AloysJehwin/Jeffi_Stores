# %%repo%%

Managed from %%upstream%% (infra/oss/templates); changes here are overwritten by the next export.

`node oss/assemble.mjs` clones every Jeffi ERP repo into place, giving the layout of the monorepo. Each service folder has its own `CLAUDE.md`.

- House rules: `infra/docs/CODE_STYLE.md`. Check a repository's change with `node infra/scripts/check-conventions.mjs --repo <name>`, and run its PR checks with `node oss/checks.mjs <name> pr`.
- Titles are `type(scope): subject` (feat fix perf refactor revert docs test ci build chore); pull requests are squash-merged under theirs.
- Each table belongs to one service, its DDL in that service's `database/` folder (`tables/<topic>.sql`, `constraints.sql`, `foreign-keys.sql`, `indexes.sql`). Never write a migration for a new table, column or index; `database/migrations/` is only for destructive or data changes.
- Don't run a formatter: the code is deliberately not auto-formatted. Keep files under 500 lines and comments short.
- Ask the code map before grepping: `npm run graphify -- query <service> "<question>"`. Each service repo ships its map in `graphify-out/`, refreshed by the export; don't edit it, and `git pull` in that repository brings the new one.
- Who uses something, across services: `npm run graphify -- uses "<name>"` reads every repo's map. Other questions across services: `npm run graphify -- query all "<question>"`. Don't build maps here: they are made upstream, after each merge.
