#!/usr/bin/env node
// Runs work on the Razer box, one repo copy per branch (infra/scripts/razer/README.md). The laptop half: ships the box*.mjs
// files to the box under their hash, runs box.mjs over ssh, streams its output and returns its exit code. RAZER_HOST picks the box.
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HOST = process.env.RAZER_HOST || 'razer-gpu'
const ROOT = '/data/jeffi-runs'
const HERE = path.dirname(fileURLToPath(import.meta.url))
const BOX = Object.fromEntries(fs.readdirSync(HERE).filter(f => /^box.*\.mjs$/.test(f)).sort().map(f => [f, fs.readFileSync(path.join(HERE, f), 'utf8')]))
const BUNDLE = JSON.stringify(BOX)
const REMOTE = `${ROOT}/bin/${crypto.createHash('sha256').update(BUNDLE).digest('hex').slice(0, 16)}`
const SSH = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=10']
const MISSING = 'RUNNER-MISSING'

const USAGE = `usage: node infra/scripts/razer/run.mjs <command> …   (box: ${HOST}, RAZER_HOST to change)
  sync <branch>                                   the branch's copy on the box, at origin/<branch> (".": the branch checked out here)
  run <branch> [--no-sync] [--db] [--redis] [--light] -- <command…>
                                                  a shell command in that copy (nice, 3 heavy jobs at once)
  check <branch> [--tsc <apps|all>] [--lint <apps|all>] [--unit <files>] [--unit-project <names>] [--unit-all]
                 [--integration [apps]] [--rtl [apps]] [--db [apps]] [--conventions] [--i18n] [--ratchets] [--ci]
                 [--verbose]                      CI's commands; prints a summary and the tail of what failed
  shots --app storefront|admin|business|controller|portal --paths /a,/b|--paths-from '<list shot dir>[#orders:2,products]'|--steps <file.json> [--widths 375,360,412,768]
        [--base <url>|preview:<branch>] [--as <email>] [--guest] [--abroad] [--fresh-login] [--deployed-api] [--tour] [--no-full] [--mirrored] [--audit] [--css <file>] [--no-pictures] [--wait <ms>] --out <laptop dir>
  preview <branch> --app storefront|admin|business|controller [--set SWITCH=on,…] [--restart|--stop]   |   preview --list
  status                                          copies, slots, previews, disk and memory on the box
  log <box log path> [--tail N] [--grep <text>]   a check's full log
  clean <branch>                                  removes the branch's copy (and its previews)`

const args = process.argv.slice(2)
if (!args.length || ['-h', '--help', 'help'].includes(args[0])) { console.log(USAGE); process.exit(args.length ? 0 : 2) }

// "." is the branch checked out here; the box only sees what is pushed, so say when this copy is ahead.
if (['sync', 'run', 'check', 'preview', 'clean'].includes(args[0]) && args[1] === '.') {
  const git = a => spawnSync('git', a, { encoding: 'utf8' }).stdout.trim()
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'])
  if (!branch || branch === 'HEAD') { console.error('"." needs a checked-out branch'); process.exit(2) }
  args[1] = branch
  const pushed = git(['ls-remote', 'origin', `refs/heads/${branch}`]).split(/\s/)[0]
  const here = git(['rev-parse', 'HEAD'])
  if (!pushed) console.error(`warning: ${branch} is not on GitHub yet; push it first`)
  else if (pushed !== here) console.error(`warning: GitHub has ${branch} at ${pushed.slice(0, 12)}, this copy is at ${here.slice(0, 12)}; the box runs what is pushed`)
  if (git(['status', '--porcelain', '--untracked-files=no'])) console.error('warning: uncommitted changes here are not on the box')
}

// shots: --out is the laptop's; the box writes to its own folder, copied back afterwards.
let out = null
let dest = null
if (args[0] === 'shots') {
  const i = args.indexOf('--out')
  if (i < 0 || !args[i + 1]) { console.error('shots needs --out <laptop dir>'); process.exit(2) }
  out = path.resolve(args[i + 1])
  args.splice(i, 2)
  const css = args.indexOf('--css') // the laptop's file: its text travels with the call
  if (css > 0) args[css + 1] = fs.readFileSync(args[css + 1]).toString('base64')
  const steps = args.indexOf('--steps') // likewise
  if (steps > 0) args[steps + 1] = fs.readFileSync(args[steps + 1]).toString('base64')
  // --paths-from <a list shot's --out, or its shots.json>[#orders:2,products]: the detail pages it recorded, one per
  // entity unless :n says more.
  const f = args.indexOf('--paths-from')
  if (f >= 0) {
    const [src, pick] = String(args[f + 1] || '').split('#')
    const file = fs.existsSync(src) && fs.statSync(src).isDirectory() ? path.join(src, 'shots.json') : src
    let j = null
    try { j = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { console.error(`--paths-from: no shots.json at ${file}`); process.exit(2) }
    const want = pick ? pick.split(',').map(s => s.split(':')) : Object.keys(j.details || {}).map(e => [e])
    const paths = want.flatMap(([e, n]) => (j.details?.[e] || []).slice(0, Number(n) || 1))
    if (!paths.length) { console.error(`--paths-from: ${file} lists no detail pages${pick ? ` for ${pick}` : ''}; shoot the list page first (an admin list shows its links at 1280, on its ?tab=list)`); process.exit(2) }
    const ai = args.indexOf('--app')
    if (j.app && ai >= 0 && args[ai + 1] !== j.app) console.error(`warning: those pages are ${j.app}'s, this run is --app ${args[ai + 1]}`)
    args.splice(f, 2)
    const pi = args.indexOf('--paths')
    if (pi >= 0) args[pi + 1] += `,${paths.join(',')}`
    else args.push('--paths', paths.join(','))
    console.error(`--paths-from: ${paths.join(' ')}`)
  }
  dest = `${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${process.pid}`
  args.push('--dest', dest)
}

// Written to a side folder and renamed, so a runner never starts from half a copy.
const UNPACK = 'const fs=require("fs"),d=process.argv[1],t=d+"."+process.pid;let s="";process.stdin.on("data",c=>s+=c).on("end",()=>{fs.mkdirSync(t,{recursive:true});for(const[n,c]of Object.entries(JSON.parse(s)))fs.writeFileSync(t+"/"+n,c);try{fs.renameSync(t,d)}catch{fs.rmSync(t,{recursive:true,force:true})}})'
function upload() {
  const r = spawnSync('ssh', [...SSH, HOST, `node -e '${UNPACK}' ${REMOTE}`], { input: BUNDLE, stdio: ['pipe', 'inherit', 'inherit'] })
  if (r.status !== 0) { console.error(`could not reach ${HOST} (is Tailscale up?)`); process.exit(255) }
}

// stdin stays open: when this process (or its ssh) goes away, the box sees EOF and stops the job.
function remote() {
  const payload = Buffer.from(JSON.stringify(args)).toString('base64')
  const child = spawn('ssh', [...SSH, HOST, `[ -s ${REMOTE}/box.mjs ] || { echo ${MISSING} >&2; exit 199; }; exec node ${REMOTE}/box.mjs ${payload}`], { stdio: ['pipe', 'inherit', 'pipe'] })
  let head = ''
  let decided = false
  child.stderr.on('data', d => {
    if (decided) return process.stderr.write(d)
    head += d.toString()
    if (head.startsWith(MISSING)) return
    if (head.length >= MISSING.length || !MISSING.startsWith(head)) { decided = true; process.stderr.write(head) }
  })
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => child.kill('SIGTERM'))
  return new Promise(resolve => child.on('close', code => resolve({ code: code ?? 255, missing: !decided && head.startsWith(MISSING) })))
}

let { code, missing } = await remote()
if (missing) { upload(); ({ code } = await remote()) }

if (out && dest) {
  fs.mkdirSync(out, { recursive: true })
  const dir = `${ROOT}/shots/${dest}`
  const tar = spawn('ssh', [...SSH, HOST, `[ -d ${dir} ] && tar -C ${dir} -cf - . && rm -rf ${dir}`], { stdio: ['ignore', 'pipe', 'inherit'] })
  const untar = spawn('tar', ['-xf', '-', '-C', out], { stdio: ['pipe', 'inherit', 'inherit'] })
  tar.stdout.pipe(untar.stdin)
  await new Promise(r => untar.on('close', r))
  const n = fs.readdirSync(out).filter(f => f.endsWith('.png')).length
  console.error(`${n} screenshots in ${out} (shots.json lists status, overflow and errors)`)
}
process.exit(code)
