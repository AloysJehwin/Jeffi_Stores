// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The custom design's look check, as the studio sees it: findings from the code, from the browser's measures and from
// the AI's answer, the worst sections chosen for a repair and the repair asked for in the design's own look.

const m = vi.hoisted(() => ({ critiqueTrees: vi.fn(), tweakSection: vi.fn() }))
vi.mock('@/lib/site/code/tree-critique', () => ({ critiqueTrees: m.critiqueTrees }))
vi.mock('@/lib/site/code/compile', () => ({ upgradeCodeProps: (props: { tree?: unknown }) => props }))
vi.mock('@/lib/site/studio/generate', () => ({ tweakSection: m.tweakSection }))

import { codeFindings, lookPrompt, measuredFindings, mergeFindings, pageSections, readLook, repairSection, repairText, sectionScore, toRepair, type LookFinding, type PageShot } from '@/lib/site/studio/custom-look'

const block = (id: string, label: string, extra: object = {}) => ({ id, type: 'code_section', v: 1, props: { label, tree: { t: 'el', id: 'n1' } }, ...extra })
const PAGE = {
  schemaVersion: 1,
  blocks: { h: block('h', 'Header'), a: block('a', 'Opening'), b: block('b', 'Our story'), x: block('x', 'Hidden', { visibility: { hidden: true } }) },
  order: ['h', 'a', 'b', 'x'],
} as any
const THEME = {} as any
const measure = (id: string, top: number, height: number, extra: object = {}) => ({ id, top, height, wide: 0, tiny: 0, small: 0, broken: 0, soft: 0, ...extra })
const SHOTS: PageShot[] = [
  { width: 390, screen: 844, height: 2000, images: ['p1', 'p2', 'p3'], measures: { overflow: 12, sections: [measure('h', 0, 80), measure('a', 80, 900, { wide: 2, tiny: 3 }), measure('b', 980, 1020, { broken: 1, small: 2 })] } },
  { width: 1280, screen: 800, height: 1500, images: ['c1', 'c2'], measures: { overflow: 0, sections: [measure('h', 0, 90), measure('a', 90, 700, { soft: 1 }), measure('b', 790, 710)] } },
]

beforeEach(() => vi.clearAllMocks())

describe('what is checked', () => {
  it('reads the sections in order, hidden ones left out', () => {
    expect(pageSections(PAGE)).toEqual([
      { id: 'h', label: 'Header' },
      { id: 'a', label: 'Opening' },
      { id: 'b', label: 'Our story' },
    ])
  })

  it('weighs the code checks: off the screen and unreadable contrast are high, heading order and descriptions low', () => {
    m.critiqueTrees.mockReturnValue([
      { code: 'off_screen', severity: 'warn', block: 'a', id: 'n1', message: 'Off a phone' },
      { code: 'contrast', severity: 'error', block: 'b', id: 'n1', message: 'Unreadable' },
      { code: 'contrast', severity: 'warn', block: 'b', id: 'n2', message: 'Faint' },
      { code: 'heading_order', severity: 'warn', block: 'a', id: 'n3', message: 'Jumps' },
      { code: 'too_long', severity: 'warn', block: 'a', id: 'n4', message: 'Long' },
    ])
    expect(codeFindings(PAGE, THEME).map(f => [f.section, f.severity, f.problem])).toEqual([
      ['a', 'high', 'Off a phone'],
      ['b', 'high', 'Unreadable'],
      ['b', 'medium', 'Faint'],
      ['a', 'low', 'Jumps'],
      ['a', 'medium', 'Long'],
    ])
    expect(m.critiqueTrees.mock.calls[0][0].map((s: { block: string }) => s.block)).toEqual(['h', 'a', 'b'])
  })

  it('finds a part fixed over the page on a phone, not one fixed on a computer only or shown only once opened', () => {
    m.critiqueTrees.mockReturnValue([])
    const el = (className: string, children: object[] = []) => ({ t: 'el', tag: 'div', id: 'n', props: { className: { k: 'lit', v: className } }, children })
    const section = (id: string, tree: object) => ({ id, type: 'code_section', v: 1, props: { label: id, tree } })
    const page = {
      schemaVersion: 1,
      order: ['h', 'a', 'b', 'c'],
      blocks: {
        h: section('h', el('sticky top-0')),
        a: section('a', el('p-4', [{ t: 'cond', test: { k: 'lit', v: true }, then: el('fixed inset-x-0 bottom-0') }])),
        b: section('b', el('md:fixed md:right-4')),
        c: section('c', { t: 'cmp', name: 'Menu', props: {}, children: [el('hidden fixed inset-0')] }),
      },
    } as any
    expect(codeFindings(page, THEME)).toEqual([{ section: 'a', severity: 'high', problem: expect.stringContaining('stays fixed over the page') }])
  })

  it("turns the browser's measures into findings, broken pictures left out when the camera kept a host back", () => {
    const all = measuredFindings(SHOTS, false)
    expect(all.map(f => [f.section, f.severity])).toEqual([
      ['a', 'high'],
      ['a', 'medium'],
      ['b', 'high'],
      ['b', 'medium'],
      ['a', 'low'],
    ])
    expect(all[0].problem).toContain('right edge of the screen on a phone')
    expect(measuredFindings(SHOTS, true).some(f => f.problem.includes('do not load'))).toBe(false)
  })
})

describe('what the AI is asked and what it answers', () => {
  it('says which pictures show which section, what was measured and that fonts are stand-ins', () => {
    const prompt = lookPrompt(pageSections(PAGE), SHOTS, { fontsShown: false, measured: [{ section: 'a', severity: 'high', problem: 'Too wide.' }] })
    expect(prompt).toContain('pictures 1-3: a phone 390 px wide')
    expect(prompt).toContain('pictures 4-5: a computer 1280 px wide')
    expect(prompt).toContain('- a "Opening" (phone 1-2, computer 4)')
    expect(prompt).toContain('- b "Our story" (phone 2-3, computer 4-5)')
    expect(prompt).toContain('- a: Too wide.')
    expect(prompt).toContain('stand-in fonts')
    expect(prompt).toContain('Look at the phone pictures first')
    expect(prompt).toContain('Nothing may cover the content for good')
    expect(lookPrompt(pageSections(PAGE), SHOTS, { fontsShown: true, measured: [] })).not.toContain('stand-in fonts')
  })

  it('keeps only findings on the page own sections, with a known severity', () => {
    const ids = new Set(['a', 'b'])
    const text = 'Here: {"findings":[{"section":"a","problem":" Text  cut off ","severity":"high"},{"section":"zz","problem":"x","severity":"high"},{"section":"b","problem":"Soft","severity":"urgent"},{"section":"b","problem":"Crowded","severity":"low"}]}'
    expect(readLook(text, ids)).toEqual([
      { section: 'a', problem: 'Text cut off', severity: 'high' },
      { section: 'b', problem: 'Crowded', severity: 'low' },
    ])
    expect(readLook('no json', ids)).toEqual([])
    expect(readLook('{"findings": 3}', ids)).toEqual([])
  })
})

describe('what is repaired', () => {
  const F = (section: string, severity: LookFinding['severity'], problem = `${section} ${severity}`): LookFinding => ({ section, severity, problem })

  it('counts a problem once and puts the worst first', () => {
    expect(mergeFindings([F('a', 'low', 'Same')], [F('a', 'low', 'same'), F('b', 'high')])).toEqual([F('b', 'high'), F('a', 'low', 'Same')])
    expect(sectionScore([F('a', 'high'), F('a', 'low'), F('b', 'medium')], 'a')).toBe(4)
  })

  it('repairs sections with a high finding or two medium ones, worst first, at most three, none skipped', () => {
    const findings = [F('a', 'medium'), F('a', 'medium', 'm2'), F('b', 'high'), F('b', 'high', 'h2'), F('c', 'medium'), F('d', 'low'), F('e', 'high'), F('f', 'high')]
    expect(toRepair(findings)).toEqual(['b', 'a', 'e'])
    expect(toRepair(findings, 3, new Set(['b']))).toEqual(['a', 'e', 'f'])
    expect(toRepair([F('c', 'medium'), F('d', 'low')])).toEqual([])
  })

  it('asks for exactly these problems, the look and every word kept', async () => {
    const text = repairText([F('a', 'high', 'The heading runs off a phone.')])
    expect(text).toContain('- The heading runs off a phone.')
    expect(text).toContain('Keep the look')
    m.tweakSection.mockResolvedValueOnce({ id: 'a', type: 'code_section', props: { label: 'Opening' } })
    const ctx = { brief: {}, plan: {}, direction: {} } as any
    const planned = { page: 'showcase' } as any
    await expect(repairSection(ctx, planned, PAGE.blocks.a, [F('a', 'high', 'The heading runs off a phone.')])).resolves.toEqual({ id: 'a', type: 'code_section', props: { label: 'Opening' } })
    expect(m.tweakSection).toHaveBeenCalledWith(ctx, PAGE.blocks.a, text, planned)
    m.tweakSection.mockRejectedValueOnce(new Error('The AI could not make that change'))
    await expect(repairSection(ctx, planned, PAGE.blocks.a, [F('a', 'high')])).resolves.toBeNull()
    await expect(repairSection(ctx, planned, { ...PAGE.blocks.a, type: 'image_banner' }, [F('a', 'high')])).resolves.toBeNull()
    await expect(repairSection(ctx, planned, PAGE.blocks.a, [])).resolves.toBeNull()
    expect(m.tweakSection).toHaveBeenCalledTimes(2)
  })
})
