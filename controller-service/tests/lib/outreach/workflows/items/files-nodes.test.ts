import { gzipSync } from 'node:zlib'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { FILE_EXECUTORS } from '@controller/lib/outreach/workflows/items/nodes/files'
import { NodeError } from '@controller/lib/outreach/workflows/items/errors'
import type { BinaryRef, Item } from '@controller/lib/outreach/workflows/items/types'
import { fakeCtx, items } from './fake-ctx'

async function outputs(type: string, config: Record<string, unknown>, input: Item[]): Promise<Item[]> {
  const r = await FILE_EXECUTORS[type].run(fakeCtx(type, config, input))
  if (r.kind !== 'output') throw new Error('expected output')
  return r.outputs[0]
}
const rejects = (p: Promise<unknown>, msg?: string | RegExp) => (msg ? expect(p).rejects.toThrow(msg) : expect(p).rejects.toBeInstanceOf(NodeError))
const bytesOf = (ref: BinaryRef): Buffer => Buffer.from(ref.data ?? '', 'base64')
const textOf = (ref: BinaryRef): string => bytesOf(ref).toString('utf8')
const file = (name: string, content: string | Uint8Array, mimeType = 'application/octet-stream'): BinaryRef => ({ mimeType, fileName: name, fileExtension: name.split('.').pop(), data: Buffer.from(content).toString('base64') })
const withFile = (ref: BinaryRef, json: Record<string, unknown> = {}, prop = 'data'): Item[] => [{ json, binary: { [prop]: ref } }]

describe('core.convertToFile', () => {
  const rows = items({ a: 1, b: 'x,y' }, { a: 2, c: true })
  const convert = (config: Record<string, unknown>, input: Item[] = rows) => outputs('core.convertToFile', config, input)

  it('writes CSV with a header, quoting and every column', async () => {
    const out = await convert({ operation: 'csv', binaryPropertyName: 'file' })
    expect(out).toHaveLength(1)
    const ref = out[0].binary?.file as BinaryRef
    expect(textOf(ref)).toBe('a,b,c\n1,"x,y",\n2,,true')
    expect(ref).toMatchObject({ mimeType: 'text/csv', fileName: 'file.csv', fileExtension: 'csv' })
    expect(out[0].pairedItem).toEqual([{ item: 0 }, { item: 1 }])
  })

  it('applies CSV options', async () => {
    const out = await convert({ operation: 'csv', options: { delimiter: ';', headerRow: false, fileName: 'x.csv', addBOM: true } })
    const ref = out[0].binary?.data as BinaryRef
    expect(bytesOf(ref).subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]))
    expect(textOf(ref).slice(1)).toBe('1;x,y;\n2;;true')
    expect(ref.fileName).toBe('x.csv')
  })

  it('writes XLSX that reads back', async () => {
    const out = await convert({ operation: 'xlsx', options: { sheetName: 'Rows' } })
    const ref = out[0].binary?.data as BinaryRef
    expect(ref.fileName).toBe('spreadsheet.xlsx')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(bytesOf(ref) as never)
    const ws = wb.getWorksheet('Rows')
    expect(ws?.getRow(1).values).toEqual([undefined, 'a', 'b', 'c'])
    expect(ws?.getRow(2).getCell(1).value).toBe(1)
    expect(ws?.getRow(3).getCell(3).value).toBe(true)
    const noHeader = await convert({ operation: 'xlsx', options: { headerRow: false } })
    const wb2 = new ExcelJS.Workbook()
    await wb2.xlsx.load(bytesOf(noHeader[0].binary?.data as BinaryRef) as never)
    expect(wb2.worksheets[0].getRow(1).getCell(1).value).toBe(1)
  })

  it('writes an HTML table, escaped', async () => {
    const html = textOf((await convert({ operation: 'html' }, items({ a: '<b>' })))[0].binary?.data as BinaryRef)
    expect(html).toContain('<th>a</th>')
    expect(html).toContain('<td>&lt;b&gt;</td>')
    expect(html).toContain('<thead>')
    const headless = textOf((await convert({ operation: 'html', options: { headerRow: false, fileName: 'p.html' } }, items({ a: 1 })))[0].binary?.data as BinaryRef)
    expect(headless).not.toContain('<th>')
  })

  it('writes JSON: one file or one per item, pretty or compact', async () => {
    const once = await convert({ operation: 'toJson', mode: 'once' })
    expect(JSON.parse(textOf(once[0].binary?.data as BinaryRef))).toEqual([{ a: 1, b: 'x,y' }, { a: 2, c: true }])
    expect(textOf(once[0].binary?.data as BinaryRef)).toContain('\n  ')
    expect(textOf((await convert({ operation: 'toJson', options: { format: false } }))[0].binary?.data as BinaryRef)).not.toContain('\n')
    const each = await convert({ operation: 'toJson', mode: 'each', options: { fileName: 'row.json' } })
    expect(each).toHaveLength(2)
    expect(JSON.parse(textOf(each[1].binary?.data as BinaryRef))).toEqual({ a: 2, c: true })
    expect(each[1].pairedItem).toEqual({ item: 1 })
    expect(each[0].binary?.data).toMatchObject({ mimeType: 'application/json', fileName: 'row.json' })
  })

  it('writes a text file per item, with encoding and BOM', async () => {
    const out = await convert({ operation: 'toText', sourceProperty: 't' }, items({ t: 'héllo' }, { t: 'two' }))
    expect(out).toHaveLength(2)
    expect(textOf(out[0].binary?.data as BinaryRef)).toBe('héllo')
    expect(out[0].binary?.data).toMatchObject({ mimeType: 'text/plain', fileName: 'file.txt' })
    const utf16 = await convert({ operation: 'toText', sourceProperty: 't', options: { encoding: 'utf16le', addBOM: true, fileName: 'u.txt' } }, items({ t: 'ab' }))
    expect(bytesOf(utf16[0].binary?.data as BinaryRef)).toEqual(Buffer.from('﻿ab', 'utf16le'))
    await rejects(convert({ operation: 'toText', sourceProperty: 'nope' }, items({ t: 'x' })), /nope/)
    await rejects(convert({ operation: 'toText', sourceProperty: '' }, items({ t: 'x' })))
  })

  it('moves a Base64 string to a file', async () => {
    const b64 = Buffer.from('%PDF-1.4').toString('base64')
    const out = await convert({ operation: 'toBinary', sourceProperty: 'b', binaryPropertyName: 'doc', options: { fileName: 'a.pdf' } }, items({ b: b64 }))
    expect(textOf(out[0].binary?.doc as BinaryRef)).toBe('%PDF-1.4')
    expect(out[0].binary?.doc).toMatchObject({ fileName: 'a.pdf', mimeType: 'application/pdf' })
    const plain = await convert({ operation: 'toBinary', sourceProperty: 'b', options: { dataIsBase64: false, mimeType: 'text/x-custom' } }, items({ b: 'plain' }))
    expect(textOf(plain[0].binary?.data as BinaryRef)).toBe('plain')
    expect(plain[0].binary?.data?.mimeType).toBe('text/x-custom')
  })

  it('writes an iCal event per item', async () => {
    const out = await convert({ operation: 'iCal', eventTitle: 'Demo, call', start: '2026-12-12T10:00:00Z', end: '2026-12-12T11:00:00Z', additionalFields: { description: 'Line 1\nLine 2', location: 'Room; 1', uid: 'abc', url: 'https://x.test', calName: 'Cal' } }, items({}, {}))
    expect(out).toHaveLength(2)
    const ics = textOf(out[0].binary?.data as BinaryRef)
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('UID:abc')
    expect(ics).toContain('DTSTART:20261212T100000Z')
    expect(ics).toContain('DTEND:20261212T110000Z')
    expect(ics).toContain('SUMMARY:Demo\\, call')
    expect(ics).toContain('DESCRIPTION:Line 1\\nLine 2')
    expect(ics).toContain('LOCATION:Room\\; 1')
    expect(ics).toContain('X-WR-CALNAME:Cal')
    expect(out[0].binary?.data).toMatchObject({ mimeType: 'text/calendar', fileName: 'event.ics' })
  })

  it('writes all-day iCal events and rejects bad dates', async () => {
    const ics = textOf((await convert({ operation: 'iCal', eventTitle: 'Day', allDay: true, start: '2026-12-12', end: '2026-12-12' }, items({})))[0].binary?.data as BinaryRef)
    expect(ics).toContain('DTSTART;VALUE=DATE:20261212')
    expect(ics).toContain('DTEND;VALUE=DATE:20261213')
    await rejects(convert({ operation: 'iCal', eventTitle: 'x', start: 'nope' }, items({})), /Start/)
  })

  it('refuses formats it cannot write', async () => {
    for (const operation of ['ods', 'xls', 'rtf']) await rejects(convert({ operation }), /not supported/)
  })
})

describe('core.extractFromFile', () => {
  const extract = (config: Record<string, unknown>, input: Item[]) => outputs('core.extractFromFile', config, input)
  const csv = file('p.csv', 'name,age\nAnn,30\nBob,25\n', 'text/csv')

  it('reads CSV rows as items', async () => {
    const out = await extract({ operation: 'csv' }, withFile(csv))
    expect(out.map(o => o.json)).toEqual([{ name: 'Ann', age: '30' }, { name: 'Bob', age: '25' }])
    expect(out[1].pairedItem).toEqual({ item: 0 })
  })

  it('applies CSV options', async () => {
    expect((await extract({ operation: 'csv', options: { headerRow: false } }, withFile(csv))).map(o => o.json)).toEqual([{ 0: 'name', 1: 'age' }, { 0: 'Ann', 1: '30' }, { 0: 'Bob', 1: '25' }])
    expect((await extract({ operation: 'csv', options: { maxRowCount: 1 } }, withFile(csv))).map(o => o.json)).toEqual([{ name: 'Ann', age: '30' }])
    expect((await extract({ operation: 'csv', options: { fromLine: 1 } }, withFile(csv))).map(o => o.json)).toEqual([{ Ann: 'Bob', 30: '25' }])
    expect((await extract({ operation: 'csv', options: { delimiter: ';' } }, withFile(file('s.csv', 'a;b\n1;2'))))[0].json).toEqual({ a: '1', b: '2' })
    expect((await extract({ operation: 'csv', options: { encoding: 'latin1' } }, withFile(file('l.csv', Buffer.from('n\ncaf\xe9', 'latin1')))))[0].json).toEqual({ n: 'café' })
    expect(await extract({ operation: 'csv', binaryPropertyName: 'f' }, withFile(csv, {}, 'f'))).toHaveLength(2)
  })

  it('keeps the source on request', async () => {
    const src = withFile(csv, { id: 7 })
    expect((await extract({ operation: 'csv' }, src))[0].json).toEqual({ name: 'Ann', age: '30' })
    const json = await extract({ operation: 'csv', options: { keepSource: 'json' } }, src)
    expect(json[0].json).toEqual({ id: 7, name: 'Ann', age: '30' })
    expect(json[0].binary).toBeUndefined()
    const both = await extract({ operation: 'csv', options: { keepSource: 'both' } }, src)
    expect(both[0].binary?.data).toBeDefined()
    expect((await extract({ operation: 'csv', options: { keepSource: 'binary' } }, src))[0].json).toEqual({ name: 'Ann', age: '30' })
  })

  it('reads text, JSON, HTML, XML and Base64 into a key', async () => {
    expect((await extract({ operation: 'text', destinationKey: 'txt' }, withFile(file('a.txt', 'hello'))))[0].json).toEqual({ txt: 'hello' })
    expect((await extract({ operation: 'html' }, withFile(file('a.html', '<p>x</p>'))))[0].json).toEqual({ data: '<p>x</p>' })
    expect((await extract({ operation: 'fromJson' }, withFile(file('a.json', '{"a":[1,2]}'))))[0].json).toEqual({ data: { a: [1, 2] } })
    expect((await extract({ operation: 'xml', destinationKey: 'x' }, withFile(file('a.xml', '<r><a>1</a><b id="2">t</b></r>'))))[0].json).toEqual({ x: { r: { a: '1', b: { id: '2', _: 't' } } } })
    expect((await extract({ operation: 'binaryToPropery' }, withFile(file('a.bin', 'hi'))))[0].json).toEqual({ data: 'aGk=' })
    await rejects(extract({ operation: 'fromJson' }, withFile(file('a.json', '{nope'))), /JSON/)
  })

  it('reads an ICS calendar', async () => {
    const ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:u1\r\nSUMMARY:Hello\\, world\r\nDTSTART:20261212T100000Z\r\nDESCRIPTION:Long\r\n  line\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
    const data = (await extract({ operation: 'fromIcs' }, withFile(file('a.ics', ics))))[0].json.data as { version: string; events: Record<string, string>[] }
    expect(data.version).toBe('2.0')
    expect(data.events).toHaveLength(1)
    expect(data.events[0]).toMatchObject({ uid: 'u1', summary: 'Hello, world', description: 'Long line' })
    expect(data.events[0].dtstart).toMatch(/^2026-12-12T10:00:00/)
  })

  describe('xlsx', () => {
    async function book(): Promise<BinaryRef> {
      const wb = new ExcelJS.Workbook()
      const ws = wb.addWorksheet('One')
      ws.addRow(['name', 'n', 'when'])
      ws.addRow(['a', 1, new Date('2026-01-02T00:00:00Z')])
      ws.addRow(['b', null, null])
      ws.addRow([null, null, null])
      ws.addRow(['c', 3, null])
      wb.addWorksheet('Two').addRow(['z'])
      return file('b.xlsx', new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer))
    }

    it('reads rows with a header, skipping empty rows and cells', async () => {
      const out = await extract({ operation: 'xlsx' }, withFile(await book()))
      expect(out.map(o => o.json)).toEqual([{ name: 'a', n: 1, when: '2026-01-02T00:00:00.000Z' }, { name: 'b' }, { name: 'c', n: 3 }])
    })

    it('includes empty cells, reads strings and raw values', async () => {
      const wb = withFile(await book())
      expect((await extract({ operation: 'xlsx', options: { includeEmptyCells: true } }, wb))[1].json).toEqual({ name: 'b', n: '', when: '' })
      expect((await extract({ operation: 'xlsx', options: { readAsString: true } }, wb))[0].json.n).toBe('1')
      expect((await extract({ operation: 'xlsx', options: { rawData: true } }, wb))[0].json.when).toBeInstanceOf(Date)
    })

    it('honours sheet, range, header and row limits', async () => {
      const wb = withFile(await book())
      expect((await extract({ operation: 'xlsx', options: { sheetName: 'Two', headerRow: false } }, wb)).map(o => o.json)).toEqual([{ A: 'z' }])
      expect((await extract({ operation: 'xlsx', options: { range: 'A1:B2' } }, wb)).map(o => o.json)).toEqual([{ name: 'a', n: 1 }])
      expect((await extract({ operation: 'xlsx', options: { maxRowCount: 1 } }, wb))).toHaveLength(1)
      expect((await extract({ operation: 'xlsx', options: { headerRow: false, range: 'A1:A2' } }, wb)).map(o => o.json)).toEqual([{ A: 'name' }, { A: 'a' }])
      await rejects(extract({ operation: 'xlsx', options: { sheetName: 'Nope' } }, wb), /Nope/)
      await rejects(extract({ operation: 'xlsx' }, withFile(file('bad.xlsx', 'not a zip'))))
    })
  })

  it('reads PDF text, or says PDF extraction is unavailable', async () => {
    const pdf = '%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 41>>stream\nBT /F1 12 Tf 20 100 Td (Hello PDF) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R/Size 6>>\n%%EOF'
    try {
      const out = await extract({ operation: 'pdf' }, withFile(file('a.pdf', pdf, 'application/pdf')))
      expect(out).toHaveLength(1)
      expect(String(out[0].json.text)).toContain('Hello PDF')
      expect(out[0].json.numpages).toBe(1)
      const pages = await extract({ operation: 'pdf', options: { joinPages: false } }, withFile(file('a.pdf', pdf, 'application/pdf')))
      expect(pages[0].json).toMatchObject({ page: 1, numpages: 1 })
    } catch (e) {
      expect(String((e as Error).message)).toMatch(/PDF extraction is not available/)
    }
  })

  it('fails on a missing file or an unsupported format', async () => {
    await rejects(extract({ operation: 'csv' }, items({})), /data/)
    await rejects(extract({ operation: 'csv', binaryPropertyName: 'other' }, withFile(csv)), /other/)
    for (const operation of ['ods', 'xls', 'rtf']) await rejects(extract({ operation }, withFile(csv)), /not supported/)
  })
})

describe('core.compression', () => {
  const run = (config: Record<string, unknown>, input: Item[]) => outputs('core.compression', config, input)
  const two: Item[] = [{ json: { id: 1 }, binary: { a: file('a.txt', 'alpha', 'text/plain'), b: file('b.txt', 'beta', 'text/plain') } }]

  it('zips several fields into one archive, then unzips them', async () => {
    const zipped = await run({ operation: 'compress', binaryPropertyName: 'a, b', outputFormat: 'zip', fileName: 'both.zip', binaryPropertyOutput: 'z' }, two)
    const ref = zipped[0].binary?.z as BinaryRef
    expect(ref).toMatchObject({ fileName: 'both.zip', mimeType: 'application/zip' })
    expect(zipped[0].json).toEqual({ id: 1 })
    expect(Object.keys((await JSZip.loadAsync(bytesOf(ref))).files).sort()).toEqual(['a.txt', 'b.txt'])
    const unzipped = await run({ operation: 'decompress', binaryPropertyName: 'z' }, [{ json: {}, binary: { z: ref } }])
    expect(Object.keys(unzipped[0].binary ?? {})).toEqual(['file_0', 'file_1'])
    expect(textOf(unzipped[0].binary?.file_0 as BinaryRef)).toBe('alpha')
    expect(unzipped[0].binary?.file_1).toMatchObject({ fileName: 'b.txt', mimeType: 'text/plain' })
  })

  it('gzips each file, then gunzips', async () => {
    const one = await run({ operation: 'compress', binaryPropertyName: 'a', outputFormat: 'gzip', binaryPropertyOutput: 'g' }, two)
    const ref = one[0].binary?.g as BinaryRef
    expect(ref).toMatchObject({ fileName: 'a.txt.gz', mimeType: 'application/gzip' })
    const back = await run({ operation: 'decompress', binaryPropertyName: 'g', outputPrefix: 'out_' }, [{ json: {}, binary: { g: ref } }])
    expect(textOf(back[0].binary?.out_0 as BinaryRef)).toBe('alpha')
    expect(back[0].binary?.out_0?.fileName).toBe('a.txt')
    const many = await run({ operation: 'compress', binaryPropertyName: 'a, b', outputFormat: 'gzip', binaryPropertyOutput: 'g' }, two)
    expect(Object.keys(many[0].binary ?? {})).toEqual(['g_0', 'g_1'])
  })

  it('decompresses a gzip file it did not make', async () => {
    const out = await run({ operation: 'decompress' }, withFile(file('x.json.gz', gzipSync(Buffer.from('{}')))))
    expect(out[0].binary?.file_0).toMatchObject({ fileName: 'x.json', mimeType: 'application/json' })
  })

  it('fails on a missing field or a file that is not an archive', async () => {
    await rejects(run({ operation: 'compress', binaryPropertyName: 'nope' }, two), /nope/)
    await rejects(run({ operation: 'decompress' }, withFile(file('a.txt', 'plain'))), /archive/)
    await rejects(run({ operation: 'decompress', binaryPropertyName: '' }, two))
  })
})

describe('core.editImage', () => {
  const png = async (w = 20, h = 10, background = '#ff0000') => file('pic.png', await sharp({ create: { width: w, height: h, channels: 4, background } }).png().toBuffer(), 'image/png')
  const edit = (config: Record<string, unknown>, input: Item[]) => outputs('core.editImage', config, input)
  const dims = async (ref: BinaryRef) => {
    const m = await sharp(bytesOf(ref)).metadata()
    return [m.width, m.height, m.format]
  }
  const run = async (config: Record<string, unknown>, ref?: BinaryRef) => (await edit(config, withFile(ref ?? (await png()), { keep: 1 })))[0]

  it('reports information', async () => {
    const out = await run({ operation: 'information' })
    expect(out.json).toMatchObject({ format: 'png', width: 20, height: 10, size: { width: 20, height: 10 }, hasAlpha: true })
    expect(out.binary?.data).toBeDefined()
  })

  it('resizes with each option', async () => {
    const size = async (resizeOption: string, width: number, height: number, ref?: BinaryRef) => (await dims((await run({ operation: 'resize', width, height, resizeOption }, ref)).binary?.data as BinaryRef)).slice(0, 2)
    expect(await size('maximumArea', 10, 10)).toEqual([10, 5])
    expect(await size('ignoreAspectRatio', 10, 10)).toEqual([10, 10])
    expect(await size('minimumArea', 30, 30)).toEqual([60, 30])
    expect(await size('percent', 50, 50)).toEqual([10, 5])
    expect(await size('onlyIfLarger', 100, 100)).toEqual([20, 10])
    expect(await size('onlyIfLarger', 10, 10)).toEqual([10, 5])
    expect(await size('onlyIfSmaller', 100, 100)).toEqual([100, 50])
    expect(await size('onlyIfSmaller', 5, 5)).toEqual([20, 10])
  })

  it('keeps the item json and other files', async () => {
    const input: Item[] = [{ json: { keep: 1 }, binary: { data: await png(), other: file('o.txt', 'x') } }]
    const out = (await edit({ operation: 'resize', width: 10, height: 10, options: { destinationKey: 'small' } }, input))[0]
    expect(out.json).toEqual({ keep: 1 })
    expect(Object.keys(out.binary ?? {}).sort()).toEqual(['data', 'other', 'small'])
    expect(out.pairedItem).toEqual({ item: 0 })
  })

  it('crops, and refuses an area outside the image', async () => {
    expect((await dims((await run({ operation: 'crop', width: 5, height: 4, positionX: 2, positionY: 1 })).binary?.data as BinaryRef)).slice(0, 2)).toEqual([5, 4])
    expect((await dims((await run({ operation: 'crop', width: 50, height: 50, positionX: 15, positionY: 0 })).binary?.data as BinaryRef)).slice(0, 2)).toEqual([5, 10])
    await rejects(run({ operation: 'crop', width: 5, height: 5, positionX: 40, positionY: 0 }), /outside/)
  })

  it('rotates, adds a border and blurs', async () => {
    expect((await dims((await run({ operation: 'rotate', rotate: 90, backgroundColor: '#ffffffff' })).binary?.data as BinaryRef)).slice(0, 2)).toEqual([10, 20])
    expect((await dims((await run({ operation: 'border', borderWidth: 2, borderHeight: 3, borderColor: '#000000' })).binary?.data as BinaryRef)).slice(0, 2)).toEqual([24, 16])
    expect((await dims((await run({ operation: 'blur', blur: 5, sigma: 2 })).binary?.data as BinaryRef)).slice(0, 2)).toEqual([20, 10])
  })

  it('creates an image without an input file', async () => {
    const out = (await edit({ operation: 'create', width: 30, height: 40, backgroundColor: '#00ff00' }, items({})))[0]
    expect(await dims(out.binary?.data as BinaryRef)).toEqual([30, 40, 'png'])
  })

  it('makes a colour transparent', async () => {
    const out = await run({ operation: 'transparent', color: '#ff0000' })
    const { data } = await sharp(bytesOf(out.binary?.data as BinaryRef)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    expect(data[3]).toBe(0)
    const kept = await run({ operation: 'transparent', color: '#0000ff' })
    const raw = await sharp(bytesOf(kept.binary?.data as BinaryRef)).ensureAlpha().raw().toBuffer()
    expect(raw[3]).toBe(255)
  })

  it('runs several steps in order', async () => {
    const out = await run({ operation: 'multiStep', operations: { operations: [{ operation: 'resize', width: 10, height: 10, resizeOption: 'ignoreAspectRatio' }, { operation: 'crop', width: 4, height: 6, positionX: 0, positionY: 0 }, { operation: 'rotate', rotate: 90 }] } })
    expect((await dims(out.binary?.data as BinaryRef)).slice(0, 2)).toEqual([6, 4])
    await rejects(run({ operation: 'multiStep', operations: { operations: [] } }))
  })

  it('writes the chosen format, quality and file name', async () => {
    const jpeg = await run({ operation: 'resize', width: 10, height: 10, options: { format: 'jpeg', quality: 60, fileName: 'out.jpeg' } })
    expect(jpeg.binary?.data).toMatchObject({ mimeType: 'image/jpeg', fileName: 'out.jpeg', fileExtension: 'jpg' })
    expect((await dims(jpeg.binary?.data as BinaryRef))[2]).toBe('jpeg')
    const webp = await run({ operation: 'resize', width: 10, height: 10, options: { format: 'webp' } })
    expect(webp.binary?.data).toMatchObject({ mimeType: 'image/webp', fileName: 'pic.webp' })
    await rejects(run({ operation: 'resize', width: 10, height: 10, options: { format: 'bmp' } }), /BMP/)
    const lo = await run({ operation: 'resize', width: 20, height: 10, options: { format: 'jpeg', quality: 5 } })
    const hi = await run({ operation: 'resize', width: 20, height: 10, options: { format: 'jpeg', quality: 100 } })
    expect(bytesOf(lo.binary?.data as BinaryRef).length).toBeLessThanOrEqual(bytesOf(hi.binary?.data as BinaryRef).length)
  })

  it('fails without an image', async () => {
    await rejects(edit({ operation: 'resize', width: 5, height: 5 }, items({})), /data/)
    await rejects(run({ operation: 'resize', width: 5, height: 5 }, file('x.png', 'not an image')))
  })
})
