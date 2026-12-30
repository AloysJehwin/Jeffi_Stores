// What a branch changed, for infra/scripts/graphify.mjs and infra/scripts/check-conventions.mjs.
import { execFileSync } from 'node:child_process'

export function git(args, cwd = process.cwd()) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'] })
}

export function tryGit(args, cwd) {
  try { return git(args, cwd).trim() } catch { return '' }
}

// Work branches start from feat/feature-release; the nearest merge-base wins.
export function defaultBase(cwd) {
  const branch = tryGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd)
  const refs = ['main', 'feat/feature-release'].includes(branch) ? ['origin/main'] : ['feat/feature-release', 'origin/main', 'main']
  const distance = base => Number(tryGit(['rev-list', '--count', `${base}..HEAD`], cwd))
  const bases = refs.map(ref => tryGit(['merge-base', 'HEAD', ref], cwd)).filter(Boolean)
  return bases.sort((a, b) => distance(a) - distance(b))[0] ?? 'HEAD'
}

/** [{ status: 'A'|'M'|'D'|'R'|'C'|'T', path, from? }] — the index, or the working tree against `base`. */
export function changedFiles({ base = 'HEAD', staged = false, cwd } = {}) {
  const fields = git(['diff', '--name-status', '-z', '-M', ...(staged ? ['--cached'] : [base])], cwd).split('\0')
  const files = []
  for (let i = 0; i + 1 < fields.length;) {
    const status = fields[i++][0]
    const from = status === 'R' || status === 'C' ? fields[i++] : undefined
    files.push({ status, path: fields[i++], from })
  }
  if (!staged) {
    for (const path of git(['ls-files', '--others', '--exclude-standard', '-z'], cwd).split('\0').filter(Boolean)) {
      files.push({ status: 'A', path })
    }
  }
  return files
}
