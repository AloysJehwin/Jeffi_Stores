#!/usr/bin/env node
// Checks every rendered mp4 in out/: streams, size and length against the library, a full decode, loudness,
// cover and sheet. Render box only (it decodes every file). Run it while no render writes to the same out/.
//   node verify-out.mjs [--out out] [--fix] [--json report.json]
// --fix deletes each bad file with its cover (and sheet for 9x16) so --skip-existing renders it again, deletes
// stray .part*.mp4 / .audio-*.wav files, and makes meta.json match the files that passed.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadLibrary, FORMATS } from './content/library.mjs'

const arg = k => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : null }
const OUT = arg('out') || path.join(path.dirname(fileURLToPath(import.meta.url)), 'out')
const FIX = process.argv.includes('--fix')
const LUFS = -14, LUFS_TOL = 1, PEAK_MAX = -1, DUR_TOL = 0.1

function probe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,sample_rate,duration:format=duration', '-of', 'json', file], { encoding: 'utf8' })
  if (r.status !== 0) return null
  try { return JSON.parse(r.stdout) } catch { return null }
}

// One pass: decodes video and audio (any error-level line fails it) and measures EBU R128 on the audio.
function decode(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-nostdin', '-loglevel', 'level+info', '-threads', '2', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 << 20 })
  const err = r.stderr || ''
  const errors = err.split('\n').filter(l => /\[(error|fatal|panic)\]/.test(l)).slice(0, 3)
  const s = err.slice(err.lastIndexOf('Summary:'))
  const I = s.match(/I:\s+(-?[\d.]+) LUFS/), P = s.match(/Peak:\s+(-?[\d.]+) dBFS/)
  return { status: r.status, errors, lufs: I ? +I[1] : null, truePeak: P ? +P[1] : null }
}

function check(v, fmt, mp4) {
  const bad = []
  const p = probe(mp4)
  if (!p) return { bad: ['unreadable'] }
  const vs = p.streams.find(s => s.codec_type === 'video'), as = p.streams.find(s => s.codec_type === 'audio')
  const { w, h } = FORMATS[fmt]
  if (!vs || vs.codec_name !== 'h264') bad.push('no h264 video')
  else if (vs.width !== w || vs.height !== h) bad.push(`size ${vs.width}x${vs.height}`)
  if (!as || as.codec_name !== 'aac' || +as.sample_rate !== 48000) bad.push('no 48 kHz aac audio')
  const vd = +(vs?.duration ?? p.format?.duration ?? 0), ad = +(as?.duration ?? 0)
  if (Math.abs(vd - v.duration) > DUR_TOL) bad.push(`video ${vd.toFixed(2)}s of ${v.duration}s`)
  if (as && Math.abs(ad - vd) > DUR_TOL) bad.push(`audio ${ad.toFixed(2)}s`)
  const d = decode(mp4)
  if (d.status !== 0 || d.errors.length) bad.push(`decode: ${d.errors[0] || `exit ${d.status}`}`.slice(0, 160))
  if (d.lufs == null || Math.abs(d.lufs - LUFS) > LUFS_TOL) bad.push(`loudness ${d.lufs} LUFS`)
  if (d.truePeak == null || d.truePeak > PEAK_MAX) bad.push(`true peak ${d.truePeak} dBTP`)
  const dir = path.dirname(mp4)
  const cover = path.join(dir, `${v.id}-${fmt}-cover.jpg`)
  if (!(fs.existsSync(cover) && fs.statSync(cover).size > 0)) bad.push('no cover')
  if (fmt === '9x16' && !fs.existsSync(path.join(dir, `${v.id}-sheet.jpg`))) bad.push('no sheet')
  return { bad, frames: Math.round(vd * 30), duration: v.duration, loudness: { lufs: d.lufs, truePeak: d.truePeak }, cover: path.basename(cover) }
}

const report = { checked: 0, good: 0, bad: [], missing: 0, stray: [], metaStale: 0, byFormat: {} }
for (const v of loadLibrary()) {
  const dir = path.join(OUT, v.id)
  if (!fs.existsSync(dir)) { report.missing += v.formats.length; continue }
  for (const f of fs.readdirSync(dir)) if (/\.part(-\d+)?\.mp4$|^\.audio-.*\.wav$/.test(f)) report.stray.push(path.join(dir, f))
  const metaFile = path.join(dir, 'meta.json')
  let meta = null
  try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) } catch {}
  let metaDirty = false
  for (const fmt of v.formats) {
    const bf = (report.byFormat[fmt] ||= { good: 0, bad: 0, missing: 0 })
    const name = `${v.id}-${fmt}.mp4`, mp4 = path.join(dir, name)
    if (!fs.existsSync(mp4)) {
      report.missing++; bf.missing++
      if (meta?.formats?.[fmt]) { delete meta.formats[fmt]; metaDirty = true }
      continue
    }
    report.checked++
    const r = check(v, fmt, mp4)
    if (r.bad.length) {
      report.bad.push({ file: mp4, why: r.bad }); bf.bad++
      console.log(`BAD ${name}: ${r.bad.join('; ')}`)
      if (FIX) {
        for (const x of [mp4, path.join(dir, `${v.id}-${fmt}-cover.jpg`), fmt === '9x16' && path.join(dir, `${v.id}-sheet.jpg`)]) if (x) fs.rmSync(x, { force: true })
        if (meta?.formats?.[fmt]) { delete meta.formats[fmt]; metaDirty = true }
      }
      continue
    }
    report.good++; bf.good++
    const prev = meta?.formats?.[fmt] || {}
    const want = { ...prev, fmt, file: name, cover: r.cover, width: FORMATS[fmt].w, height: FORMATS[fmt].h, frames: r.frames, duration: r.duration, bytes: fs.statSync(mp4).size, loudness: r.loudness }
    if (JSON.stringify(prev) !== JSON.stringify(want)) {
      meta ||= { id: v.id, title: v.title, duration: v.duration, fps: 30, formats: {} }
      meta.formats[fmt] = want; metaDirty = true
    }
  }
  if (metaDirty && meta) { report.metaStale++; if (FIX) fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2)) }
}
if (FIX) for (const s of report.stray) fs.rmSync(s, { force: true })

console.log(`checked ${report.checked}: ${report.good} good, ${report.bad.length} bad; ${report.missing} not rendered; ${report.stray.length} stray temp files; ${report.metaStale} meta.json ${FIX ? 'fixed' : 'stale'}${FIX ? '' : '; --fix deletes the bad and stray files'}`)
for (const [f, c] of Object.entries(report.byFormat)) console.log(`  ${f}: ${c.good} good, ${c.bad} bad, ${c.missing} missing`)
if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify(report, null, 2))
process.exit(report.bad.length && !FIX ? 1 : 0)
