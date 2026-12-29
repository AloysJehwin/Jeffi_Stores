import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { buildVersionFile, versionFileText, versionIndexText } from '@/lib/site/themes/showcase/build'
import { UI_STYLE_IDS, type UiStyleId } from '@/lib/site/studio/ui-styles'
import { THEMES_DIR } from './registry'

// The ready-made Showcase section versions: infra/scripts/site-themes/showcase/<look>/<kind>.<variant>.jsx into
// themes/showcase/versions/<look>.json and its index. Run after changing a source:
//   npx tsx --tsconfig infra/scripts/site-themes/tsconfig.json infra/scripts/site-themes/generate-showcase.ts

const SOURCES = path.resolve(__dirname, 'showcase')
const OUT = path.join(THEMES_DIR, 'showcase/versions')

const looks = readdirSync(SOURCES, { withFileTypes: true })
  .filter(d => d.isDirectory())
  .map(d => d.name)
  .filter((l): l is UiStyleId => (UI_STYLE_IDS as string[]).includes(l))
  .sort()

for (const look of looks) {
  const dir = path.join(SOURCES, look)
  const files = readdirSync(dir).map(name => ({ name, text: readFileSync(path.join(dir, name), 'utf8') }))
  const file = buildVersionFile(look, files)
  writeFileSync(path.join(OUT, `${look}.json`), versionFileText(file))
  console.log(`${look}: ${file.versions.length} versions`)
}
writeFileSync(path.join(OUT, 'index.ts'), versionIndexText(looks))
