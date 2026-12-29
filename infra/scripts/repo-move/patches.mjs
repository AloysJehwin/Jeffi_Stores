// What the general rewrite can't know: build contexts that become a service's own folder, names put together at
// run time, and paths that belong to the Jeffi-ERP repos rather than to this one. Each edit names the text it
// expects (in the file's new place); text that is no longer there is reported, never guessed.
import { DB_PATCHES } from './database.mjs'

const RELEASE = 'infra/deploy/ai-platform/overlays/razer/host/ai-gateway-release.sh'
const BUILD = 'sudo -n /opt/buildkit/bin/buildctl build --frontend dockerfile.v0 --local context=. --local dockerfile='

const dropPrefix = prefix => line => line.replace(new RegExp(`(\\s)${prefix}/`, 'g'), '$1')

export const PATCHES = [
  // The box release fetches each service folder and builds it with that folder as its context.
  { file: RELEASE, find: "fetch that commit's ai-platform/ from GitHub", replace: "fetch that commit's AI service folders from GitHub" },
  { file: RELEASE, find: 'echo "== Fetching ai-platform at ${1:0:8}"', replace: 'echo "== Fetching the AI services at ${1:0:8}"' },
  {
    file: RELEASE,
    find: `  tar -xzf "$work/src.tar.gz" -C "$work" --strip-components=1 --wildcards '*/ai-platform/*'
  src=$work/ai-platform
  [ -f "$src/paddleocr/Dockerfile" ] || { echo "ai-platform not found at $1" >&2; exit 1; }`,
    replace: `  # One folder per service; the manifests are under infra/deploy/ai-platform. An older commit has none of them.
  mkdir "$work/tree"
  tar -xzf "$work/src.tar.gz" -C "$work/tree" --strip-components=1 --wildcards \\
    '*/ai-gateway-service/*' '*/ocr-service/*' '*/translate-service/*' '*/infra/deploy/ai-platform/*'
  src=$work/tree
  [ -f "$src/ocr-service/Dockerfile" ] || { echo "AI services not found at $1" >&2; exit 1; }`,
  },
  { file: RELEASE, find: `(cd "$src" && ${BUILD}gateway`, replace: `(cd "$src/ai-gateway-service" && ${BUILD}gateway` },
  { file: RELEASE, find: `(cd "$src" && ${BUILD}paddleocr`, replace: `(cd "$src/ocr-service" && ${BUILD}.` },
  { file: RELEASE, find: `(cd "$src" && ${BUILD}translate`, replace: `(cd "$src/translate-service" && ${BUILD}.` },
  { file: RELEASE, find: '"$src/deploy/overlays/razer"', replace: '"$src/infra/deploy/ai-platform/overlays/razer"', count: 2 },
  { file: RELEASE, find: '"$src/paddleocr/sample.png"', replace: '"$src/ocr-service/sample.png"' },
  { file: RELEASE, find: 'self=$LIVE/deploy/overlays/razer/host/', replace: 'self=$LIVE/infra/deploy/ai-platform/overlays/razer/host/' },
  // The OCR and translation images: their folder is now the whole build context.
  { file: 'ocr-service/Dockerfile', find: 'Built on the Razer box from ai-platform/', replace: 'Built on the Razer box from ocr-service/' },
  { file: 'ocr-service/Dockerfile', find: '(deploy/overlays/razer/host/ai-gateway-release.sh)', replace: '(infra/deploy/ai-platform/overlays/razer/host/ai-gateway-release.sh)' },
  { file: 'ocr-service/Dockerfile', find: '--local dockerfile=paddleocr', replace: '--local dockerfile=.' },
  { file: 'ocr-service/Dockerfile', re: /^COPY .*$/gm, replace: dropPrefix('paddleocr') },
  { file: 'translate-service/Dockerfile', find: 'Built on the Razer box from ai-platform/', replace: 'Built on the Razer box from translate-service/' },
  { file: 'translate-service/Dockerfile', find: '(deploy/overlays/razer/host/ai-gateway-release.sh)', replace: '(infra/deploy/ai-platform/overlays/razer/host/ai-gateway-release.sh)' },
  { file: 'translate-service/Dockerfile', find: '--local dockerfile=translate', replace: '--local dockerfile=.' },
  { file: 'translate-service/Dockerfile', re: /^COPY .*$/gm, replace: dropPrefix('translate') },
  { file: 'ai-gateway-service/README.md', optional: true, find: 'from `ai-platform/` in an up-to-date checkout on the box', replace: 'from the root of an up-to-date checkout on the box' },
  { file: 'ai-gateway-service/README.md', optional: true, find: `\nsudo /opt/buildkit/bin/buildctl build --frontend dockerfile.v0 --local context=. --local dockerfile=gateway \\
  --output type=image,name=docker.io/jeffi/ai-gateway:latest,unpack=true`, replace: `\n(cd ai-gateway-service && sudo /opt/buildkit/bin/buildctl build --frontend dockerfile.v0 --local context=. --local dockerfile=gateway \\
  --output type=image,name=docker.io/jeffi/ai-gateway:latest,unpack=true)` },
  { file: 'ai-gateway-service/README.md', optional: true, find: `\nsudo /opt/buildkit/bin/buildctl build --frontend dockerfile.v0 --local context=. --local dockerfile=paddleocr \\
  --output type=image,name=docker.io/jeffi/paddleocr:latest,unpack=true`, replace: `\n(cd ocr-service && sudo /opt/buildkit/bin/buildctl build --frontend dockerfile.v0 --local context=. --local dockerfile=. \\
  --output type=image,name=docker.io/jeffi/paddleocr:latest,unpack=true)` },
  { file: 'ai-gateway-service/README.md', optional: true, find: `\nsudo /opt/buildkit/bin/buildctl build --frontend dockerfile.v0 --local context=. --local dockerfile=translate \\
  --secret id=hf_token,src=/etc/jeffi/hf_token --output type=image,name=docker.io/jeffi/translate:latest,unpack=true`, replace: `\n(cd translate-service && sudo /opt/buildkit/bin/buildctl build --frontend dockerfile.v0 --local context=. --local dockerfile=. \\
  --secret id=hf_token,src=/etc/jeffi/hf_token --output type=image,name=docker.io/jeffi/translate:latest,unpack=true)` },
  { file: 'ai-gateway-service/README.md', optional: true, find: 'kubectl apply -k deploy/overlays/razer', replace: 'kubectl apply -k infra/deploy/ai-platform/overlays/razer' },
  { file: 'ai-gateway-service/README.md', optional: true, find: '- **deploy/** — kustomize:', replace: '- **`infra/deploy/ai-platform/`** — kustomize:' },
  // The gateway image: its context is the bare folder name.
  { file: '.github/workflows/ci.yml', find: '-f ai-platform/gateway/Dockerfile ai-platform }', replace: '-f ai-gateway-service/gateway/Dockerfile ai-gateway-service }' },
  { file: 'infra/deploy/k8s/bootstrap/build-push-ecr.sh', find: 'BCTX=ai-platform ;;', replace: 'BCTX=ai-gateway-service ;;' },
  // Compose files: names put together from the slot, and --project-directory so their paths stay read from the root
  // (and .env found there), as when they sat in it.
  { file: 'controller-service/src/lib/provisioning/user-data.ts', find: 'docker compose -f docker-compose.infra.yml -f docker-compose.\\${SLOT}.yml', replace: 'docker compose --project-directory . -f infra/compose/docker-compose.infra.yml -f infra/compose/docker-compose.\\${SLOT}.yml' },
  { file: 'infra/deploy/blue-green-deploy.sh', re: /(?<![\w/])docker-compose\.\$\{(IDLE|ACTIVE)\}\.yml/g, replace: 'infra/compose/docker-compose.${$1}.yml', expect: 'infra/compose/docker-compose.${IDLE}.yml' },
  { file: 'infra/deploy/blue-green-deploy.sh', re: /docker compose -f /g, replace: 'docker compose --project-directory . -f ', expect: 'docker compose --project-directory . -f ' },
  // Root scripts whose tool found its config at the root by itself.
  { file: 'package.json', find: '"typecheck": "tsc --noEmit"', replace: '"typecheck": "tsc --noEmit -p infra/tsconfig.json"' },
  { file: 'package.json', find: '"test": "vitest run"', replace: '"test": "vitest run --config infra/vitest.config.ts"' },
  { file: 'package.json', find: '"test:watch": "vitest"', replace: '"test:watch": "vitest --config infra/vitest.config.ts"' },
  { file: 'package.json', find: '"test:coverage": "vitest run --coverage"', replace: '"test:coverage": "vitest run --config infra/vitest.config.ts --coverage"' },
  // The services' tsconfigs extend ../infra/tsconfig.services.json: in the image too.
  { file: 'infra/deploy/services.Dockerfile', find: 'COPY tsconfig.services.json ./', replace: 'COPY infra/tsconfig.services.json infra/' },
  { file: 'infra/deploy/k8s/platform/46-document-service.yaml', find: 'mountPath: /app/tsconfig.services.json,', replace: 'mountPath: /app/infra/tsconfig.services.json,' },
  // A worktree's fallback into the main checkout, above the root: one level deeper now. (A rule could not tell it
  // from a path it already wrote, on a second run.)
  { file: 'infra/tests/responsive/tsconfig.sweep.json', find: '"../../../../../node_modules/next/dist/compiled/server-only/empty.js"', replace: '"../../../../../../node_modules/next/dist/compiled/server-only/empty.js"' },
  // ai-platform/ splits in four services and infra/deploy/ai-platform/: the AI platform keeps its exemption and its card.
  { file: 'infra/scripts/check-ai-routing.mjs', find: '  /^ai-platform\\//,\n', replace: '  /^(?:ai-gateway|ocr|translate|picture)-service\\//,\n  /^infra\\/deploy\\/ai-platform\\//,\n' },
  { file: 'infra/scripts/affected.mjs', find: "else if (/^ai-platform\\//.test(f)) services.add('ai-gateway')", replace: "else if (/^(?:ai-gateway|translate|picture)-service\\/|^infra\\/deploy\\/ai-platform\\//.test(f)) services.add('ai-gateway')" },
  // The UI specs sit in every service's ui-tests: the config's folder was the root.
  { file: 'infra/playwright.ui.config.ts', find: "testDir: '.',", replace: "testDir: '..'," },
  // A command the doc runs from a service's folder, in a doc whose own folder sat at the same depth.
  { file: 'infra/docs/TEAM_DEV_CREDENTIALS.md', find: 'node ../scripts/team-env.mjs run --set', replace: 'node ../infra/scripts/team-env.mjs run --set' },
  // Scripts that reach the root by counting folders up from their own.
  { file: 'infra/scripts/social-videos/run-batch.sh', find: "resolve('../../package.json')", replace: "resolve('../../../package.json')" },
  { file: 'infra/scripts/social-videos/run-batch.sh', find: '(cd ../.. && npx', replace: '(cd ../../.. && npx' },
  { file: 'infra/tests/voice-e2e/e2e/config.py', find: 'ROOT = HARNESS_DIR.parent.parent\n', replace: 'ROOT = HARNESS_DIR.parent.parent.parent\n' },
  { file: 'infra/tests/voice-e2e/e2e/serve_voice.py', find: 'HERE.parent.parent.parent / "voice-service"', replace: 'HERE.parent.parent.parent.parent / "voice-service"' },
  { file: 'infra/tests/voice-e2e/run.py', find: 'ROOT = HERE.parent.parent\n', replace: 'ROOT = HERE.parent.parent.parent\n' },
  // Our oss/ tools' own folder, named in the files the export copies to the workspace's oss/.
  { file: 'infra/vitest.config.ts', find: 'each running its own tests/.', replace: 'each running the tests in its folder.' },
  // Code maps: the shared units' new folders.
  { file: 'infra/scripts/lib/graph-cut.mjs', find: "export const SHARED_UNITS = ['packages/store-core', 'packages', 'ai-platform']", replace: "export const SHARED_UNITS = ['infra/shared/store-core', 'infra/shared']" },
  { file: 'infra/scripts/lib/graph-cut.mjs', find: '`packages` is every shared package except store-core', replace: '`infra/shared` is every shared package except store-core' },
  { file: 'infra/scripts/lib/graph-cut.mjs', find: "const ALIASES = { 'store-core': 'packages/store-core',", replace: "const ALIASES = { 'store-core': 'infra/shared/store-core', packages: 'infra/shared', shared: 'infra/shared', 'ai-platform': 'ai-gateway-service'," },
  { file: 'infra/scripts/lib/graph-cut.mjs', find: '(?=([a-z0-9-]+-service|ai-platform|packages|infra|tests|scripts)\\/)', replace: '(?=([a-z0-9-]+-service|infra)\\/)' },
  { file: 'infra/scripts/lib/graphify-run.py', find: "folders = ['ai-platform', 'packages', 'packages/store-core',", replace: "folders = ['infra/shared', 'infra/shared/store-core'," },
  { file: 'infra/scripts/graphify.test.mjs', find: "/tenancy/src/x.ts'), 'packages')", replace: "/tenancy/src/x.ts'), 'infra/shared')" },
  { file: 'infra/scripts/graphify.test.mjs', find: "/gateway/app.py'), 'ai-platform')", replace: "/gateway/app.py'), 'ai-gateway-service')" },
  { file: 'infra/scripts/graphify.test.mjs', find: "'packages', 'infra']", replace: "'infra/shared', 'infra']", count: 2 },
  // Unit names, and the temporary checkout's own layout (a bare folder and a template path the rewrite cannot read).
  { file: 'infra/scripts/graphify.test.mjs', find: "[['debit_fn', true, 'packages'],", replace: "[['debit_fn', true, 'infra/shared']," },
  { file: 'infra/scripts/graphify.test.mjs', find: "'calls', 'packages'],", replace: "'calls', 'infra/shared'],", count: 2 },
  { file: 'infra/scripts/graphify.test.mjs', find: 'debit\\(\\) \\(packages\\)/', replace: 'debit\\(\\) \\(infra\\/shared\\)/', count: 2 },
  { file: 'infra/scripts/graphify.test.mjs', find: "path.join(work, 'scripts', f))", replace: "path.join(work, 'infra/scripts', f))" },
  { file: 'infra/scripts/graphify.test.mjs', find: '${work}/packages/graphify-out', replace: '${work}/infra/shared/graphify-out' },
  // The gateway's folder named alone, as a list entry or a value.
  { file: 'infra/scripts/audit-gate.mjs', find: "const PROJECTS = ['.', 'ai-platform', 'mobile-service/client']", replace: "const PROJECTS = ['.', 'ai-gateway-service', 'mobile-service/client']" },
  { file: '.github/audit-allowlist.json', find: '"project": "ai-platform"', replace: '"project": "ai-gateway-service"' },
  { file: '.github/workflows/ci.yml', optional: true, find: 'npm audit (root, ai-platform, mobile app)', replace: 'npm audit (root, ai-gateway-service, mobile app)' },
  { file: 'infra/scripts/fast-clone.mjs', find: "'ai-platform', 'voice-service'", replace: "'ai-gateway-service', 'ocr-service', 'translate-service', 'picture-service', 'voice-service'", count: 2 },
  { file: 'infra/scripts/razer/box-check.mjs', find: "'ai-gateway': ['ai-platform', ", replace: "'ai-gateway': ['ai-gateway-service', ", count: 2 },
  { file: 'infra/scripts/onboarding.mjs', find: "ai: { what: 'ai-platform packages', done: 'ai-platform/node_modules',", replace: "ai: { what: 'ai-gateway-service packages', done: 'ai-gateway-service/node_modules'," },
  { file: 'infra/deploy/k8s/hotfix/lib.sh', find: 'ai-gateway) echo ai-platform ;;', replace: 'ai-gateway) echo ai-gateway-service ;;' },
  { file: 'infra/deploy/k8s/bootstrap/build-push-ecr.sh', optional: true, find: 'the build context is the ai-platform folder.', replace: 'the build context is the ai-gateway-service folder.' },
  { file: 'infra/deploy/ai-platform/overlays/razer/kustomization.yaml', optional: true, find: '#   kubectl apply -k deploy/overlays/razer', replace: '#   kubectl apply -k infra/deploy/ai-platform/overlays/razer' },
  // A test's regex escapes the slashes of the path core-resize.sh prints, which no rule reads.
  { file: 'infra/deploy/azure/postgres/apply.test.mjs', find: 'way back: bash deploy\\/azure\\/core-resize\\.sh', replace: 'way back: bash infra\\/deploy\\/azure\\/core-resize\\.sh' },
  // dev/env.mjs's at() and exists() join their arguments to the root: a folder given as its own argument is no path.
  { file: 'infra/scripts/dev/database.mjs', find: "at('scripts', 'db-files.mjs')", replace: "at('infra', 'scripts', 'db-files.mjs')", count: 2 },
  { file: 'infra/scripts/onboarding.mjs', find: "exists('scripts', 'setup-test-db.sh')", replace: "exists('infra', 'scripts', 'setup-test-db.sh')" },
  { file: 'infra/scripts/onboarding.mjs', find: "exists('scripts', 'local-tenant.ts')", replace: "exists('infra', 'scripts', 'local-tenant.ts')" },
  // The Pages upload names the site's folder bare, without a slash.
  { file: '.github/workflows/architecture-pages.yml', find: '          path: architecture\n', replace: '          path: infra/architecture\n' },
  // Init lists the scripts workflows run with an unanchored group, which would read deploy/x.sh out of infra/deploy/x.sh.
  { file: '.github/workflows/ci.yml', find: "grep -ohE '(\\.github/scripts|deploy)/[A-Za-z0-9_./-]+\\.sh'", replace: "grep -ohE '(\\.github/scripts|infra/deploy)/[A-Za-z0-9_./-]+\\.sh'" },
  // Folders that are not store code, for the locale check: tooling and the AI and voice services; infra/shared is.
  {
    file: 'infra/scripts/lib/store-locale.mjs',
    find: "  /^[^/]+$/,\n  /^(?:scripts|deploy|oss|docs|architecture|ai-platform|voice-service|graphify-out|vendor)\\//,",
    replace: "  /^(?:infra\\/)?[^/]+$/,\n  /^(?:infra\\/(?:scripts|deploy|oss|docs|architecture|vendor)|ai-gateway-service|ocr-service|translate-service|picture-service|voice-service|graphify-out)\\//,",
  },
  ...DB_PATCHES,
]

// Paths that are the Jeffi-ERP repos' own and look like moved ones here: the workspace repo's oss/ folder (its tools,
// and the promotion branches oss/<repo>/pr-<n>) and a service's database/ folder. Our oss/templates and oss/workspace
// are ours. (The style guide moves with ours: every repo gets it at infra/docs/CODE_STYLE.md, the path each service's
// CLAUDE.md and the org's CONTRIBUTING name.)
const ORG = /^(?:oss\/(?!templates\b|workspace\b)|database\/)/
const ORG_FILES = ['oss/templates/', 'oss/workspace/', 'oss/tests/']
// Prose that names someone else's tree with a moved name.
// The allow list names files inside the org's repos ("<repo>:<path>"), never ours.
// The document manifest's ConfigMap key and subPath are names (no / allowed); its mount path is patched.
const PROTECT = {
  'docs/plans/WORKFLOWS_N8N_PARITY.md': /^packages\/(?!store-core\/)/, 'docs/plans/UPI_YOUPI_PG.md': /^packages\/(?!store-core\/)/,
  'oss/secret-scan-allow.txt': /^/, 'deploy/k8s/platform/46-document-service.yaml': /^tsconfig\.services\.json$/,
  // Its bare oss/ is the workspace repo's folder or a promotion branch (oss/<repo>/pr-<n>); ours reads infra/oss/.
  'oss/README.md': /^oss\/$/,
}
// Our org tests run here: a path they join onto this repo's root (`rooted`) is ours.
export const protectedToken = (oldFile, token, { rooted = false } = {}) =>
  (ORG_FILES.some(d => oldFile.startsWith(d)) && !(rooted && oldFile.startsWith('oss/tests/')) && ORG.test(token)) ||
  Boolean(PROTECT[oldFile]?.test(token))

// Names that hold the repo root in one file, beside the usual ones (REPO, ROOT, …).
export const ROOT_VARS = { 'deploy/test-store/test-store.sh': ['SRC'] }

// Applies the patches for one file (by its new path). Returns the text and the edits whose text was not there; an
// edit already made (its result present) is not counted.
export function applyPatches(file, text) {
  const missed = []
  for (const p of PATCHES.filter(x => x.file === file)) {
    if (p.re) {
      const hits = text.match(new RegExp(p.re.source, p.re.flags.replace('g', '') + 'g'))?.length ?? 0
      if (hits) text = text.replace(p.re, p.replace)
      else if (!(p.expect && text.includes(p.expect))) missed.push(p)
      continue
    }
    const n = text.split(p.find).length - 1
    if (n === 0) {
      if (!text.includes(p.replace)) missed.push(p)
      continue
    }
    if (p.count && n !== p.count) missed.push({ ...p, found: n })
    text = text.split(p.find).join(p.replace)
  }
  return { text, missed }
}
