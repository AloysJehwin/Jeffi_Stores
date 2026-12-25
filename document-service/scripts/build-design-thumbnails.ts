// Renders each design's sample invoice and rasterises page 1 into public/designs/<key>.png, and the sample for a store
// outside India into public/designs/abroad (needs poppler's pdftoppm).
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { DESIGNS, renderDocument } from '../src/designs/index.js'
import { sampleRequest, sampleRequestAbroad } from '../src/designs/sample.js'
import { withRegionDefaults } from '../src/regime.js'
import { computeTotals } from '../src/totals.js'

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../public/designs')
const tmp = mkdtempSync(path.join(tmpdir(), 'thumbs-'))
const sets = [
  { dir: out, req: sampleRequest('invoice'), number: 'INV/2026-27/0042' },
  { dir: path.join(out, 'abroad'), req: withRegionDefaults(sampleRequestAbroad('invoice'), { country: 'DE', taxRegime: 'none', currency: 'EUR' }), number: 'INV/2026/0042' },
]
for (const { dir, req, number } of sets) {
  mkdirSync(dir, { recursive: true })
  for (const d of DESIGNS) {
    const pdf = path.join(tmp, `${d.key}.pdf`)
    writeFileSync(pdf, await renderDocument(d.key, 'invoice', req, computeTotals(req), number, 'https://public.jeffistores.in/d/sample'))
    execFileSync('pdftoppm', ['-png', '-r', '110', '-f', '1', '-l', '1', '-singlefile', pdf, path.join(tmp, d.key)])
    await sharp(path.join(tmp, `${d.key}.png`)).resize({ width: 640 }).png({ compressionLevel: 9, palette: true }).toFile(path.join(dir, `${d.key}.png`))
    console.log(path.relative(out, path.join(dir, d.key)))
  }
}
rmSync(tmp, { recursive: true, force: true })
