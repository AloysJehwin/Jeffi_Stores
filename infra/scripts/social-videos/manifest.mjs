#!/usr/bin/env node
// One row per video for the posting step: files, captions and hashtags per platform, the Hindi
// caption, duration, formats and the music licence. Writes out/manifest.json and out/manifest.csv.
//   node manifest.mjs [--out out]
import fs from 'node:fs'
import path from 'node:path'
import { loadLibrary } from './content/library.mjs'
import { captions, plain } from './content/captions.mjs'
import { MUSIC } from './audio/synth.mjs'

const i = process.argv.indexOf('--out')
const OUT = i > 0 ? process.argv[i + 1] : 'out'
const PLATFORMS = ['instagram', 'facebook', 'linkedin', 'youtube', 'x']

const rows = loadLibrary().map(v => {
  const metaFile = path.join(OUT, v.id, 'meta.json')
  const meta = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : null
  const files = {}
  for (const f of v.formats) {
    const m = meta?.formats?.[f]
    files[f] = m ? { video: `${v.id}/${m.file}`, cover: `${v.id}/${m.cover}`, width: m.width, height: m.height, bytes: m.bytes } : null
  }
  const cap = captions(v)
  const platforms = Object.fromEntries(PLATFORMS.map(p => [p, { ...cap[p], file: files[cap[p].format]?.video || null }]))
  return {
    id: v.id,
    series: v.series,
    title: plain(v.title),
    hook: plain(v.hook),
    template: v.template,
    theme: v.theme || 'sand',
    duration: v.duration,
    formats: v.formats,
    rendered: v.formats.every(f => files[f]),
    files,
    sheet: meta && fs.existsSync(path.join(OUT, v.id, `${v.id}-sheet.jpg`)) ? `${v.id}/${v.id}-sheet.jpg` : null,
    platforms,
    hindi: cap.hindi?.text || null,
    facts: v.facts,
    music: meta ? meta.music : MUSIC,
    loudness: meta?.formats?.['9x16']?.loudness || null,
    batch: v.batch || null,
  }
})

fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), count: rows.length, rendered: rows.filter(r => r.rendered).length, videos: rows }, null, 2))

const csvCell = s => `"${String(s ?? '').replace(/"/g, '""')}"`
const head = ['id', 'series', 'title', 'duration', 'formats', 'rendered', ...['9x16', '4x5', '1x1', '16x9'].map(f => `file_${f}`), 'cover_9x16',
  ...PLATFORMS.flatMap(p => [`${p}_file`, `${p}_text`]), 'youtube_title', 'hindi', 'music_source', 'music_licence', 'lufs', 'true_peak', 'facts']
const lines = [head.join(',')]
for (const r of rows) {
  lines.push([
    r.id, r.series, r.title, r.duration, r.formats.join(' '), r.rendered ? 'yes' : 'no',
    ...['9x16', '4x5', '1x1', '16x9'].map(f => r.files[f]?.video || ''), r.files['9x16']?.cover || '',
    ...PLATFORMS.flatMap(p => [r.platforms[p].file || '', r.platforms[p].text]), r.platforms.youtube.title, r.hindi || '',
    r.music?.source || '', r.music?.licence || '', r.loudness?.lufs ?? '', r.loudness?.truePeak ?? '', r.facts.join(' '),
  ].map(csvCell).join(','))
}
fs.writeFileSync(path.join(OUT, 'manifest.csv'), lines.join('\n') + '\n')
console.log(`manifest: ${rows.length} videos, ${rows.filter(r => r.rendered).length} rendered -> ${OUT}/manifest.json, ${OUT}/manifest.csv`)
