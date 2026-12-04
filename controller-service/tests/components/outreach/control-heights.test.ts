// @vitest-environment node
//
// One control height on the workflow screens: h-control (32px) through the kit's components. A pinned height, an unpinned
// native control or a smaller icon button is a regression; this scan names the file and line.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = path.resolve(__dirname, '../../../src')
const ROOTS = [path.join(SRC, 'components/outreach'), path.join(SRC, 'app/(controller)/controller/workflows')]

const BANNED: { re: RegExp; why: string }[] = [
  { re: /!h-[5-7]/, why: 'a pinned !h-5..7 height; use the kit button or control (h-control)' },
  { re: /!py-0/, why: '!py-0 squeezes a control; use the kit button or control' },
  { re: /<select/, why: 'a native <select>; use AdminSelect' },
  { re: /\binputCls\b/, why: 'inputCls (unpinned); use fieldInputCls, TextInput or NumberInput' },
  { re: /type="file"/, why: 'a native file input; use the kit FileButton' },
  { re: /type="checkbox"/, why: 'a bare checkbox; use Toggle in a flex h-control items-center row' },
  { re: /IconButton[^>]*size="sm"/, why: 'IconButton size="sm"; use the default (md)' },
  { re: /size="xs"/, why: 'size="xs"; use the default size' },
  { re: /size="compact"/, why: 'size="compact"; use the default size' },
]

function files(dir: string, out: string[] = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) files(p, out)
    else if (/\.tsx?$/.test(e.name)) out.push(p)
  }
  return out
}

describe('workflow screens: one control height', () => {
  const all = ROOTS.flatMap(r => files(r))

  it('scans the outreach components and the workflow pages', () => {
    expect(all.length).toBeGreaterThan(50)
  })

  it('has no banned control pattern in any file', () => {
    const hits: string[] = []
    for (const f of all) {
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        for (const { re, why } of BANNED) if (re.test(line)) hits.push(`${path.relative(SRC, f)}:${i + 1}: ${why}`)
      })
    }
    expect(hits).toEqual([])
  })
})
