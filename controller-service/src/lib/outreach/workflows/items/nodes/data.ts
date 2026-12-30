// Data-transformation executors of the items engine (infra/docs/plans/WORKFLOWS_N8N_FULL_PARITY.md). Parameter names and defaults follow n8n's.

import { createHash, createHmac, createPrivateKey, createPublicKey, createSign, randomBytes, randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { parse as parseHtml } from 'node-html-parser'
import { XMLBuilder, XMLParser } from 'fast-xml-parser'
import { marked } from 'marked'
import TurndownService from 'turndown'
import { SignJWT, decodeJwt, decodeProtectedHeader, jwtVerify } from 'jose'
import { NodeError } from '../errors'
import type { Item, ItemsContext, ItemsNodeExecutor, ItemsResult, PairedItem } from '../types'
import { clone, deletePath, fieldList, getPath, hasPath, isPlainObject, keyOf, sameValue, setPath } from '../util'

type Obj = Record<string, unknown>

const bool = (v: unknown, d = false): boolean => (v === undefined || v === null || v === '' ? d : v === true || v === 'true')
const text = (v: unknown, d = ''): string => (v === undefined || v === null ? d : String(v))
const num = (v: unknown, d: number): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return v === undefined || v === null || v === '' || Number.isNaN(n) ? d : n
}
const out = (items: Item[]): ItemsResult => ({ kind: 'output', outputs: [items] })
const allPaired = (n: number): PairedItem[] => Array.from({ length: n }, (_, item) => ({ item }))
const rowsOf = <T>(ctx: ItemsContext, name: string, i = 0): T[] => {
  const v = ctx.param<unknown>(name, i, [])
  return Array.isArray(v) ? (v as T[]) : []
}
const isEmpty = (v: unknown): boolean => v === undefined || v === null || v === ''
const parseJsonObject = (v: unknown, what: string, itemIndex: number): Obj => {
  let val = v
  if (typeof val === 'string') {
    try {
      val = JSON.parse(val)
    } catch {
      throw new NodeError(`${what} is not valid JSON`, { itemIndex })
    }
  }
  if (!isPlainObject(val)) throw new NodeError(`${what} must be a JSON object`, { itemIndex })
  return val
}
/** Same JSON whatever the key order. */
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (isPlainObject(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x))

// ---------- Edit Fields (Set) ----------
interface Assignment {
  id?: string
  name: string
  value: unknown
  type?: string
}

function convertValue(v: unknown, type: string, name: string): unknown {
  const fail = (): never => {
    throw new Error(`The value of "${name}" cannot be converted to ${type}`)
  }
  switch (type) {
    case 'string':
      if (v === undefined || v === null) return v
      return typeof v === 'object' ? JSON.stringify(v) : String(v)
    case 'number': {
      if (typeof v === 'number') return v
      if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v)
      if (typeof v === 'boolean') return v ? 1 : 0
      return fail()
    }
    case 'boolean': {
      if (typeof v === 'boolean') return v
      if (typeof v === 'string' && /^(true|false)$/i.test(v.trim())) return v.trim().toLowerCase() === 'true'
      if (v === 1 || v === 0) return v === 1
      return fail()
    }
    case 'array': {
      if (Array.isArray(v)) return v
      if (typeof v === 'string') {
        try {
          const p = JSON.parse(v)
          if (Array.isArray(p)) return p
        } catch {
          /* falls through */
        }
      }
      return fail()
    }
    case 'object': {
      if (isPlainObject(v)) return v
      if (typeof v === 'string') {
        try {
          const p = JSON.parse(v)
          if (isPlainObject(p)) return p
        } catch {
          /* falls through */
        }
      }
      return fail()
    }
    default:
      return v
  }
}

const setNode: ItemsNodeExecutor = {
  async run(ctx) {
    const result: Item[] = []
    ctx.inputs[0].forEach((item, i) => {
      const mode = ctx.param<string>('mode', i, 'manual')
      const opt = (k: string, d: boolean) => bool(ctx.param(`options.${k}`, i, d), d)
      const dot = opt('dotNotation', true)
      const ignoreErrors = opt('ignoreConversionErrors', false)
      const keepBinary = opt('includeBinary', true) && !opt('stripBinary', false)
      const includeOthers = bool(ctx.param('includeOtherFields', i, false))
      const include = ctx.param<string>('include', i, 'all')
      const copies = bool(ctx.param('duplicateItem', i, false)) ? 1 + Math.max(0, Math.floor(num(ctx.param('duplicateCount', i, 0), 0))) : 1

      const base = (): Obj => {
        if (!includeOthers) return {}
        if (include === 'selected') {
          const o: Obj = {}
          for (const f of fieldList(ctx.param('includeFields', i, ''))) if (hasPath(item.json, f, dot)) setPath(o, f, clone(getPath(item.json, f, dot)), dot)
          return o
        }
        const o = clone(item.json)
        if (include === 'except') for (const f of fieldList(ctx.param('excludeFields', i, ''))) deletePath(o, f, dot)
        return o
      }

      const json = base()
      if (mode === 'raw') {
        Object.assign(json, parseJsonObject(ctx.param('jsonOutput', i, '{}'), 'JSON output', i))
      } else {
        const list = ctx.param<{ assignments?: Assignment[] }>('assignments', i, { assignments: [] })?.assignments ?? []
        for (const a of list) {
          if (!a.name) continue
          let value = a.value
          try {
            value = convertValue(a.value, a.type ?? 'string', a.name)
          } catch (e) {
            if (!ignoreErrors) throw new NodeError((e as Error).message, { itemIndex: i, description: 'Turn on "Ignore Type Conversion Errors" to keep the value as it is.' })
          }
          setPath(json, a.name, value, dot)
        }
      }
      for (let c = 0; c < copies; c++) {
        const o: Item = { json: c === 0 ? json : clone(json), pairedItem: { item: i } }
        if (keepBinary && item.binary) o.binary = item.binary
        result.push(o)
      }
    })
    return out(result)
  },
}

// ---------- Rename Keys ----------
function renameDeep(v: unknown, re: RegExp, to: string, depth: number, level = 0): unknown {
  if (Array.isArray(v)) return v.map(x => renameDeep(x, re, to, depth, level))
  if (!isPlainObject(v)) return v
  const deeper = depth === -1 || level < depth
  const o: Obj = {}
  for (const [k, val] of Object.entries(v)) {
    re.lastIndex = 0
    o[k.replace(re, to)] = deeper ? renameDeep(val, re, to, depth, level + 1) : val
  }
  return o
}

const renameKeys: ItemsNodeExecutor = {
  async run(ctx) {
    const result = ctx.inputs[0].map((item, i) => {
      let json = clone(item.json)
      for (const r of rowsOf<{ currentKey?: string; newKey?: string }>(ctx, 'keys.key', i)) {
        if (!r.currentKey || !r.newKey) continue
        const v = getPath(json, r.currentKey)
        if (v === undefined) continue
        deletePath(json, r.currentKey)
        setPath(json, r.newKey, v)
      }
      for (const r of rowsOf<{ searchRegex?: string; replaceRegex?: string; options?: { caseInsensitive?: boolean; depth?: number } }>(ctx, 'additionalOptions.regexReplacement.replacements', i)) {
        if (!r.searchRegex) continue
        let re: RegExp
        try {
          re = new RegExp(r.searchRegex, bool(r.options?.caseInsensitive) ? 'gi' : 'g')
        } catch {
          throw new NodeError(`"${r.searchRegex}" is not a valid regular expression`, { itemIndex: i })
        }
        json = renameDeep(json, re, text(r.replaceRegex), num(r.options?.depth, -1)) as Obj
      }
      const o: Item = { json, pairedItem: { item: i } }
      if (item.binary) o.binary = item.binary
      return o
    })
    return out(result)
  },
}

// ---------- Split Out ----------
const splitOut: ItemsNodeExecutor = {
  async run(ctx) {
    const result: Item[] = []
    ctx.inputs[0].forEach((item, i) => {
      const fields = fieldList(ctx.param('fieldToSplitOut', i, ''))
      if (!fields.length) throw new NodeError('No field to split out is set', { itemIndex: i })
      const dests = fieldList(ctx.param('options.destinationFieldName', i, ''))
      const dot = !bool(ctx.param('options.disableDotNotation', i, false))
      const include = ctx.param<string>('include', i, 'noOtherFields')
      const lists = fields.map((f, fi) => {
        const v = getPath(item.json, f, dot)
        if (v === undefined) throw new NodeError(`The field '${f}' wasn't found in the input item`, { itemIndex: i, description: 'Check the field name, or that an earlier node sets it.' })
        const values = Array.isArray(v) ? v : isPlainObject(v) ? Object.values(v) : [v]
        return { dest: dests[fi] || f, values }
      })
      const count = Math.max(...lists.map(l => l.values.length))
      for (let k = 0; k < count; k++) {
        let json: Obj = {}
        if (include === 'allOtherFields') {
          json = clone(item.json)
          for (const f of fields) deletePath(json, f, dot)
        } else if (include === 'selectedOtherFields') {
          for (const f of fieldList(ctx.param('fieldsToInclude', i, ''))) if (hasPath(item.json, f, dot)) setPath(json, f, clone(getPath(item.json, f, dot)), dot)
        }
        for (const l of lists) if (k < l.values.length) setPath(json, l.dest, l.values[k], dot)
        const o: Item = { json, pairedItem: { item: i } }
        if (bool(ctx.param('options.includeBinary', i, false)) && item.binary) o.binary = item.binary
        result.push(o)
      }
    })
    return out(result)
  },
}

// ---------- Aggregate ----------
const aggregate: ItemsNodeExecutor = {
  async run(ctx) {
    const input = ctx.inputs[0]
    const dot = !bool(ctx.param('options.disableDotNotation', 0, false))
    const json: Obj = {}
    if (ctx.param<string>('aggregate', 0, 'aggregateIndividualFields') === 'aggregateAllItemData') {
      const dest = text(ctx.param('destinationFieldName', 0, 'data'), 'data') || 'data'
      const include = ctx.param<string>('include', 0, 'allFields')
      const inc = fieldList(ctx.param('fieldsToInclude', 0, ''))
      const exc = fieldList(ctx.param('fieldsToExclude', 0, ''))
      json[dest] = input.map(it => {
        if (include === 'specifiedFields') {
          const o: Obj = {}
          for (const f of inc) if (hasPath(it.json, f, dot)) setPath(o, f, clone(getPath(it.json, f, dot)), dot)
          return o
        }
        const o = clone(it.json)
        if (include === 'allFieldsExcept') for (const f of exc) deletePath(o, f, dot)
        return o
      })
    } else {
      const keepMissing = bool(ctx.param('options.keepMissing', 0, false))
      const merge = bool(ctx.param('options.mergeLists', 0, false))
      const unique = bool(ctx.param('options.keepOnlyUnique', 0, false))
      const rows = rowsOf<{ fieldToAggregate?: string; renameField?: boolean; outputFieldName?: string }>(ctx, 'fieldsToAggregate.fieldToAggregate', 0)
      if (!rows.length) throw new NodeError('No field to aggregate is set', { description: 'Add a field under "Fields To Aggregate".' })
      for (const r of rows) {
        const name = text(r.fieldToAggregate)
        if (!name) throw new NodeError('A field to aggregate has no name')
        const outName = bool(r.renameField) && r.outputFieldName ? r.outputFieldName : name
        let values: unknown[] = []
        let found = 0
        for (const it of input) {
          const v = getPath(it.json, name, dot)
          if (v !== undefined) found++
          if (v === undefined) {
            if (keepMissing) values.push(null)
            continue
          }
          values.push(clone(v))
        }
        if (input.length && !found && !keepMissing) throw new NodeError(`The field '${name}' wasn't found in any input item`, { description: 'Turn on "Keep Missing And Null Values" to output an empty list instead.' })
        if (merge) values = values.flatMap(v => (Array.isArray(v) ? v : [v]))
        if (unique) {
          const seen = new Set<string>()
          values = values.filter(v => (seen.has(keyOf(v)) ? false : (seen.add(keyOf(v)), true)))
        }
        setPath(json, outName, values, dot)
      }
    }
    const item: Item = { json, pairedItem: allPaired(input.length) }
    if (bool(ctx.param('options.includeBinaries', 0, false))) {
      const binary: NonNullable<Item['binary']> = {}
      input.forEach((it, idx) => {
        for (const [prop, ref] of Object.entries(it.binary ?? {})) binary[prop in binary ? `${prop}_${idx}` : prop] = ref
      })
      if (Object.keys(binary).length) item.binary = binary
    }
    return out([item])
  },
}

// ---------- Summarize ----------
interface SummRow {
  aggregation?: string
  field?: string
  includeEmpty?: boolean
  separateBy?: string
  customSeparator?: string
}
const SUMM_PREFIX: Record<string, string> = { append: 'appended_', average: 'average_', concatenate: 'concatenated_', count: 'count_', countUnique: 'unique_count_', max: 'max_', min: 'min_', sum: 'sum_' }

function summarizeGroup(rows: SummRow[], items: Item[], idxs: number[], dot: boolean): Obj {
  const res: Obj = {}
  for (const r of rows) {
    const field = text(r.field)
    const agg = text(r.aggregation, 'count')
    const vals = idxs.map(i => getPath(items[i].json, field, dot))
    const filled = vals.filter(v => !isEmpty(v))
    const nums = filled.map(v => (typeof v === 'number' ? v : Number(v))).filter(n => !Number.isNaN(n))
    const includeEmpty = bool(r.includeEmpty)
    const sepBy = r.separateBy ?? ','
    const sep = sepBy === 'other' ? text(r.customSeparator) : sepBy
    let value: unknown
    switch (agg) {
      case 'append':
        value = (includeEmpty ? vals.filter(v => v !== undefined) : filled).map(v => clone(v))
        break
      case 'average':
        value = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null
        break
      case 'concatenate':
        value = (includeEmpty ? vals.filter(v => v !== undefined) : filled).map(v => (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(sep)
        break
      case 'count':
        value = filled.length
        break
      case 'countUnique':
        value = new Set(filled.map(keyOf)).size
        break
      case 'max':
        value = nums.length ? Math.max(...nums) : null
        break
      case 'min':
        value = nums.length ? Math.min(...nums) : null
        break
      case 'sum':
        value = nums.reduce((a, b) => a + b, 0)
        break
      default:
        throw new NodeError(`Unknown aggregation "${agg}"`)
    }
    res[`${SUMM_PREFIX[agg]}${field}`] = value
  }
  return res
}

const summarize: ItemsNodeExecutor = {
  async run(ctx) {
    const input = ctx.inputs[0]
    const dot = !bool(ctx.param('options.disableDotNotation', 0, false))
    const rows = rowsOf<SummRow>(ctx, 'fieldsToSummarize.values', 0).filter(r => r.field || r.aggregation)
    if (!rows.length) throw new NodeError('No fields to summarize are set', { description: 'Add a row under "Fields to Summarize".' })
    const continueMissing = bool(ctx.param('options.continueIfFieldNotFound', 0, false))
    for (const r of rows) {
      if (!r.field) throw new NodeError('A summarize row has no field')
      if (input.length && !input.some(it => getPath(it.json, r.field as string, dot) !== undefined) && !continueMissing) {
        throw new NodeError(`Field '${r.field}' wasn't found in any input item`, { description: 'Turn on "Continue if Field Not Found" to skip it.' })
      }
    }
    const splitBy = fieldList(ctx.param('fieldsToSplitBy', 0, ''))
    const skipEmpty = bool(ctx.param('options.skipEmptySplitFields', 0, false))
    const groups = new Map<string, { values: unknown[]; idxs: number[] }>()
    input.forEach((it, i) => {
      const values = splitBy.map(f => getPath(it.json, f, dot))
      if (skipEmpty && values.some(isEmpty)) return
      const key = values.map(keyOf).join('\u0000')
      const g = groups.get(key)
      if (g) g.idxs.push(i)
      else groups.set(key, { values, idxs: [i] })
    })
    if (!splitBy.length && !groups.size) groups.set('', { values: [], idxs: [] })
    const single = ctx.param<string>('options.outputFormat', 0, 'separateItems') === 'singleItem'
    if (single && splitBy.length) {
      const json: Obj = {}
      for (const g of groups.values()) {
        let node = json
        splitBy.forEach((f, level) => {
          const bucket = (node[f] ??= {}) as Obj
          const k = text(g.values[level])
          if (level === splitBy.length - 1) bucket[k] = summarizeGroup(rows, input, g.idxs, dot)
          else node = (bucket[k] ??= {}) as Obj
        })
      }
      return out([{ json, pairedItem: allPaired(input.length) }])
    }
    const result: Item[] = []
    for (const g of groups.values()) {
      const json: Obj = {}
      splitBy.forEach((f, k) => setPath(json, f, g.values[k], dot))
      Object.assign(json, summarizeGroup(rows, input, g.idxs, dot))
      result.push({ json, pairedItem: g.idxs.map(item => ({ item })) })
    }
    return out(single ? [{ json: result[0]?.json ?? {}, pairedItem: allPaired(input.length) }] : result)
  },
}

// ---------- Sort ----------
const collator = new Intl.Collator('en')
const typeRank = (v: unknown): number => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2)

function compareValues(a: unknown, b: unknown, dir: number): number {
  const am = a === undefined || a === null
  const bm = b === undefined || b === null
  if (am || bm) return am && bm ? 0 : am ? 1 : -1
  const ra = typeRank(a)
  const rb = typeRank(b)
  if (ra !== rb) return (ra - rb) * dir
  if (ra === 0) return ((a as number) - (b as number)) * dir
  if (ra === 1) return collator.compare(a as string, b as string) * dir
  return collator.compare(canon(a), canon(b)) * dir
}

const sort: ItemsNodeExecutor = {
  async run(ctx) {
    const input = ctx.inputs[0]
    const type = ctx.param<string>('type', 0, 'simple')
    if (type === 'code') throw new NodeError('Sort by code is not available here: use a Code node to sort with a script', { description: 'Or sort by fields in this node.' })
    const order = input.map((_, i) => i)
    if (type === 'random') {
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[order[i], order[j]] = [order[j], order[i]]
      }
    } else {
      const dot = !bool(ctx.param('options.disableDotNotation', 0, false))
      const fields = rowsOf<{ fieldName?: string; order?: string }>(ctx, 'sortFieldsUi.sortField', 0).filter(f => f.fieldName)
      if (!fields.length) throw new NodeError('No sorting specified', { description: 'Add a field under "Fields To Sort By".' })
      order.sort((x, y) => {
        for (const f of fields) {
          const c = compareValues(getPath(input[x].json, f.fieldName as string, dot), getPath(input[y].json, f.fieldName as string, dot), f.order === 'descending' ? -1 : 1)
          if (c) return c
        }
        return 0
      })
    }
    return out(order.map(i => ({ ...input[i], pairedItem: { item: i } })))
  },
}

// ---------- Limit ----------
const limit: ItemsNodeExecutor = {
  async run(ctx) {
    const input = ctx.inputs[0]
    const max = Math.max(0, Math.floor(num(ctx.param('maxItems', 0, 1), 1)))
    const last = ctx.param<string>('keep', 0, 'firstItems') === 'lastItems'
    const start = last ? Math.max(0, input.length - max) : 0
    return out(input.slice(start, last ? undefined : max).map((it, k) => ({ ...it, pairedItem: { item: start + k } })))
  },
}

// ---------- Remove Duplicates ----------
const removeDuplicates: ItemsNodeExecutor = {
  async run(ctx) {
    const input = ctx.inputs[0]
    const op = ctx.param<string>('operation', 0, 'removeDuplicateInputItems')
    if (op === 'clearDeduplicationHistory') {
      const sd = await ctx.helpers.staticData(ctx.param<string>('options.scope', 0, 'node') === 'workflow' ? 'global' : 'node')
      delete sd.data.dedupe
      await sd.save()
      return out(input)
    }
    if (op === 'removeItemsRepeatedWithinPreviousExecutions') {
      const scope = ctx.param<string>('options.scope', 0, 'node') === 'workflow' ? 'global' : 'node'
      const size = Math.max(1, Math.floor(num(ctx.param('options.historySize', 0, 10000), 10000)))
      const logic = ctx.param<string>('logic', 0, 'removeItemsWithAlreadySeenKeyValues')
      const sd = await ctx.helpers.staticData(scope)
      const store = (isPlainObject(sd.data.dedupe) ? sd.data.dedupe : {}) as { seen?: string[]; maxNum?: number; maxDate?: string }
      const kept: Item[] = []
      if (logic === 'removeItemsUpToStoredIncrementalKey') {
        let max = store.maxNum
        const top = max
        input.forEach((it, i) => {
          const v = Number(ctx.param('incrementalDedupeValue', i, undefined))
          if (Number.isNaN(v)) throw new NodeError('The value to dedupe on is not a number', { itemIndex: i })
          if (top === undefined || v > top) {
            kept.push({ ...it, pairedItem: { item: i } })
            if (max === undefined || v > max) max = v
          }
        })
        if (max !== undefined) store.maxNum = max
      } else if (logic === 'removeItemsUpToStoredDate') {
        const top = store.maxDate ? Date.parse(store.maxDate) : undefined
        let max = top
        input.forEach((it, i) => {
          const raw = ctx.param<unknown>('dateDedupeValue', i, undefined)
          const t = raw instanceof Date ? raw.getTime() : Date.parse(text(raw))
          if (Number.isNaN(t)) throw new NodeError('The value to dedupe on is not a valid date', { itemIndex: i })
          if (top === undefined || t > top) {
            kept.push({ ...it, pairedItem: { item: i } })
            if (max === undefined || t > max) max = t
          }
        })
        if (max !== undefined) store.maxDate = new Date(max).toISOString()
      } else {
        const seen = store.seen ?? []
        const known = new Set(seen)
        input.forEach((it, i) => {
          const k = keyOf(ctx.param('dedupeValue', i, undefined))
          if (known.has(k)) return
          known.add(k)
          seen.push(k)
          kept.push({ ...it, pairedItem: { item: i } })
        })
        store.seen = seen.length > size ? seen.slice(-size) : seen
      }
      sd.data.dedupe = store
      await sd.save()
      return out(kept)
    }
    const compare = ctx.param<string>('compare', 0, 'allFields')
    const dot = !bool(ctx.param('options.disableDotNotation', 0, false))
    const exclude = fieldList(ctx.param('fieldsToExclude', 0, ''))
    const selected = fieldList(ctx.param('fieldsToCompare', 0, ''))
    const only = compare === 'selectedFields' && bool(ctx.param('options.removeOtherFields', 0, false))
    if (compare === 'selectedFields' && !selected.length) throw new NodeError('No fields to compare are set', { description: 'Add the fields under "Fields To Compare".' })
    const seen = new Set<string>()
    const kept: Item[] = []
    input.forEach((it, i) => {
      let key: string
      let json: Obj = it.json
      if (compare === 'selectedFields') {
        const picked: Obj = {}
        for (const f of selected) {
          if (!hasPath(it.json, f, dot)) throw new NodeError(`The field '${f}' is missing from an input item`, { itemIndex: i, description: 'Every item needs the fields you compare.' })
          setPath(picked, f, getPath(it.json, f, dot), dot)
        }
        key = canon(picked)
        if (only) json = clone(picked)
      } else if (compare === 'allFieldsExcept') {
        const c = clone(it.json)
        for (const f of exclude) deletePath(c, f, dot)
        key = canon(c)
      } else key = canon(it.json)
      if (seen.has(key)) return
      seen.add(key)
      const o: Item = { json, pairedItem: { item: i } }
      if (it.binary && !only) o.binary = it.binary
      kept.push(o)
    })
    return out(kept)
  },
}

// ---------- Compare Datasets ----------
const compareDatasets: ItemsNodeExecutor = {
  async run(ctx) {
    const A = ctx.inputs[0] ?? []
    const B = ctx.inputs[1] ?? []
    const pairs = rowsOf<{ field1?: string; field2?: string }>(ctx, 'mergeByFields.values', 0).filter(p => p.field1 || p.field2)
    if (!pairs.length || pairs.some(p => !p.field1 || !p.field2)) throw new NodeError('Fields to match are not set', { description: 'Add a row under "Fields to Match" with a field for both inputs.' })
    const fuzzy = bool(ctx.param('options.fuzzyCompare', 0, false))
    const dot = !bool(ctx.param('options.disableDotNotation', 0, false))
    const multi = ctx.param<string>('options.multipleMatches', 0, 'first') === 'all'
    const skip = new Set(fieldList(ctx.param('options.skipFields', 0, '')))
    const resolve = ctx.param<string>('resolve', 0, 'includeBoth')
    const prefer = ctx.param<string>('preferWhenMix', 0, 'input1')
    const except = fieldList(ctx.param('exceptWhenMix', 0, ''))
    const norm = (v: unknown): string => (fuzzy ? (typeof v === 'object' && v !== null ? canon(v) : text(v)) : keyOf(v))
    const keyOfItem = (it: Item, side: 'field1' | 'field2'): string | null => {
      const vals = pairs.map(p => getPath(it.json, p[side] as string, dot))
      return vals.some(v => v === undefined) ? null : vals.map(norm).join('\u0000')
    }
    const index = new Map<string, number[]>()
    B.forEach((b, bi) => {
      const k = keyOfItem(b, 'field2')
      if (k === null) return
      const l = index.get(k)
      if (l) l.push(bi)
      else index.set(k, [bi])
    })
    const aOnly: Item[] = []
    const sameOut: Item[] = []
    const diffOut: Item[] = []
    const usedB = new Set<number>()
    A.forEach((a, ai) => {
      const k = keyOfItem(a, 'field1')
      const cands = k === null ? [] : (index.get(k) ?? [])
      if (!cands.length) {
        aOnly.push({ ...a, pairedItem: { item: ai, input: 0 } })
        return
      }
      for (const bi of multi ? cands : [cands[0]]) {
        usedB.add(bi)
        const b = B[bi]
        const keys: Obj = {}
        pairs.forEach(p => (keys[p.field1 as string] = getPath(a.json, p.field1 as string, dot)))
        const sameF: Obj = {}
        const diffF: Record<string, { inputA: unknown; inputB: unknown }> = {}
        for (const f of new Set([...Object.keys(a.json), ...Object.keys(b.json)])) {
          if (skip.has(f)) continue
          if (sameValue(a.json[f], b.json[f], fuzzy) || canon(a.json[f]) === canon(b.json[f])) sameF[f] = a.json[f]
          else diffF[f] = { inputA: a.json[f], inputB: b.json[f] }
        }
        const paired: PairedItem[] = [{ item: ai, input: 0 }, { item: bi, input: 1 }]
        if (!Object.keys(diffF).length) {
          sameOut.push({ json: { keys, same: sameF, different: {} }, pairedItem: paired })
          continue
        }
        let json: Obj
        if (resolve === 'preferInput1') json = clone(a.json)
        else if (resolve === 'preferInput2') json = clone(b.json)
        else if (resolve === 'mix') {
          const [main, other] = prefer === 'input2' ? [b.json, a.json] : [a.json, b.json]
          json = clone(main)
          for (const f of except) if (f in other) json[f] = clone(other[f])
        } else json = { keys, same: sameF, different: diffF }
        diffOut.push({ json, pairedItem: paired })
      }
    })
    const bOnly = B.map((b, bi) => ({ ...b, pairedItem: { item: bi, input: 1 } as PairedItem })).filter((_, bi) => !usedB.has(bi))
    return { kind: 'output', outputs: [aOnly, sameOut, diffOut, bOnly] }
  },
}

// ---------- Date & Time ----------
function toDateTime(v: unknown, zone: string, fromFormat: string, itemIndex: number): DateTime {
  let dt: DateTime
  if (v instanceof Date) dt = DateTime.fromJSDate(v, { zone })
  else if (typeof v === 'number') dt = DateTime.fromMillis(v < 1e11 ? v * 1000 : v, { zone })
  else {
    const s = text(v).trim()
    if (!s) throw new NodeError('The date is empty', { itemIndex })
    if (fromFormat) dt = DateTime.fromFormat(s, fromFormat, { zone })
    else {
      dt = DateTime.fromISO(s, { zone })
      if (!dt.isValid) dt = DateTime.fromRFC2822(s, { zone })
      if (!dt.isValid) dt = DateTime.fromHTTP(s, { zone })
      if (!dt.isValid) dt = DateTime.fromSQL(s, { zone })
      if (!dt.isValid && /^\d{9,13}$/.test(s)) dt = DateTime.fromMillis(s.length <= 10 ? Number(s) * 1000 : Number(s), { zone })
      if (!dt.isValid && !Number.isNaN(Date.parse(s))) dt = DateTime.fromMillis(Date.parse(s), { zone })
    }
  }
  if (!dt.isValid) throw new NodeError(`Invalid date: ${text(v)}`, { itemIndex, description: dt.invalidExplanation ?? 'Check the date, or set "From Format" in Options.' })
  return dt
}

const DEFAULT_DATE_FIELD: Record<string, string> = {
  getCurrentDate: 'currentDate',
  addToDate: 'new date',
  subtractFromDate: 'new date',
  formatDate: 'formattedDate',
  roundDate: 'roundedDate',
  getTimeBetweenDates: 'timeDifference',
  extractDate: 'extractedDate',
}

const dateTime: ItemsNodeExecutor = {
  async run(ctx) {
    const op = ctx.param<string>('operation', 0, 'getCurrentDate')
    const input = ctx.inputs[0].length ? ctx.inputs[0] : op === 'getCurrentDate' ? [{ json: {} } as Item] : []
    const result = input.map((item, i) => {
      const zone = text(ctx.param('options.timezone', i, ''), '') || ctx.workflow.timezone || 'UTC'
      if (!DateTime.local().setZone(zone).isValid) throw new NodeError(`Unknown timezone "${zone}"`, { itemIndex: i })
      const fromFormat = text(ctx.param('options.fromFormat', i, ''))
      const date = () => toDateTime(ctx.param('date', i, undefined), zone, fromFormat, i)
      let value: unknown
      switch (op) {
        case 'getCurrentDate': {
          let dt = DateTime.fromJSDate(ctx.now, { zone })
          if (!bool(ctx.param('includeTime', i, true), true)) dt = dt.startOf('day')
          value = dt.toISO()
          break
        }
        case 'addToDate':
        case 'subtractFromDate': {
          const unit = text(ctx.param('timeUnit', i, 'days'), 'days')
          const n = num(ctx.param('magnitude', i, 0), 0)
          value = (op === 'addToDate' ? date().plus({ [unit]: n }) : date().minus({ [unit]: n })).toISO()
          break
        }
        case 'formatDate': {
          const fmt = ctx.param<string>('format', i, 'yyyy-MM-dd')
          const dt = date()
          if (fmt === 'ISO') value = dt.toISO()
          else if (fmt === 'custom') {
            const custom = text(ctx.param('customFormat', i, ''))
            if (!custom) throw new NodeError('The custom format is empty', { itemIndex: i })
            value = dt.toFormat(custom)
          } else value = dt.toFormat(fmt)
          break
        }
        case 'roundDate': {
          const dt = date()
          value = (ctx.param<string>('mode', i, 'roundDown') === 'roundUp' ? dt.endOf(ctx.param<string>('to', i, 'month') as 'month') : dt.startOf(ctx.param<string>('toNearest', i, 'month') as 'month')).toISO()
          break
        }
        case 'getTimeBetweenDates': {
          const start = toDateTime(ctx.param('startDate', i, undefined), zone, fromFormat, i)
          const end = toDateTime(ctx.param('endDate', i, undefined), zone, fromFormat, i)
          const raw = ctx.param<unknown>('units', i, ['day'])
          const units = (Array.isArray(raw) ? raw : [raw]).map(u => `${text(u)}s`) as ('days')[]
          const dur = end.diff(start, units.length ? units : ['days'])
          value = bool(ctx.param('options.isoString', i, false)) ? dur.toISO() : dur.toObject()
          break
        }
        case 'extractDate': {
          const dt = date()
          const part = ctx.param<string>('part', i, 'day')
          value = part === 'week' ? dt.weekNumber : (dt as unknown as Record<string, number>)[part]
          break
        }
        default:
          throw new NodeError(`Unknown operation "${op}"`, { itemIndex: i })
      }
      const field = text(ctx.param('outputFieldName', i, ''), '') || DEFAULT_DATE_FIELD[op]
      const keep = bool(ctx.param('options.includeInputFields', i, false))
      const json: Obj = keep ? { ...clone(item.json), [field]: value } : { [field]: value }
      const o: Item = { json, pairedItem: { item: i } }
      if (keep && item.binary) o.binary = item.binary
      return o
    })
    return out(result)
  },
}

// ---------- Crypto ----------
const HASH_ALGS: Record<string, string> = { MD5: 'md5', SHA1: 'sha1', SHA256: 'sha256', SHA384: 'sha384', SHA512: 'sha512', 'SHA3-256': 'sha3-256', 'SHA3-384': 'sha3-384', 'SHA3-512': 'sha3-512' }
const ASCII = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

function secretValue(ctx: ItemsContext, name: unknown, what: string, itemIndex: number): string {
  const n = text(name).trim()
  if (!n) throw new NodeError(`${what} is not set`, { itemIndex, description: 'Pick the name of a platform secret. Never type the key itself.' })
  const v = ctx.helpers.secret(n)
  if (!v) throw new NodeError(`The secret "${n}" has no value`, { itemIndex, description: 'Ask an admin to add it to the platform secrets.' })
  return v
}

const crypto: ItemsNodeExecutor = {
  async run(ctx) {
    const result: Item[] = []
    for (const [i, item] of ctx.inputs[0].entries()) {
      const action = ctx.param<string>('action', i, 'hash')
      const prop = text(ctx.param('dataPropertyName', i, 'data'), 'data') || 'data'
      let value: string
      if (action === 'generate') {
        const kind = ctx.param<string>('encodingType', i, 'uuid')
        const len = Math.max(1, Math.floor(num(ctx.param('stringLength', i, 32), 32)))
        if (kind === 'uuid') value = randomUUID()
        else if (kind === 'hex') value = randomBytes(Math.ceil(len / 2)).toString('hex').slice(0, len)
        else if (kind === 'base64') value = randomBytes(Math.ceil((len * 3) / 4)).toString('base64').slice(0, len)
        else value = Array.from(randomBytes(len), b => ASCII[b % ASCII.length]).join('')
      } else {
        const encoding = ctx.param<string>('encoding', i, 'hex') === 'base64' ? 'base64' : 'hex'
        let data: string | Uint8Array
        if (bool(ctx.param('binaryData', i, false)) && action !== 'sign') {
          const bp = text(ctx.param('binaryPropertyName', i, 'data'), 'data')
          const ref = item.binary?.[bp]
          if (!ref) throw new NodeError(`The item has no binary field "${bp}"`, { itemIndex: i })
          data = await ctx.helpers.readBinary(ref)
        } else data = text(ctx.param('value', i, ''))
        if (action === 'sign') {
          const key = secretValue(ctx, ctx.param('privateKey', i, ''), 'Private Key', i)
          try {
            value = createSign(text(ctx.param('algorithm', i, 'RSA-SHA256'), 'RSA-SHA256')).update(data).sign(key, encoding)
          } catch (e) {
            throw new NodeError(`Signing failed: ${(e as Error).message}`, { itemIndex: i })
          }
        } else {
          const type = text(ctx.param('type', i, 'MD5'), 'MD5')
          const alg = HASH_ALGS[type]
          if (!alg) throw new NodeError(`Unknown hash type "${type}"`, { itemIndex: i })
          if (action === 'hmac') value = createHmac(alg, secretValue(ctx, ctx.param('secret', i, ''), 'Secret', i)).update(data).digest(encoding)
          else value = createHash(alg).update(data).digest(encoding)
        }
      }
      const o: Item = { json: { ...clone(item.json), [prop]: value }, pairedItem: { item: i } }
      if (item.binary) o.binary = item.binary
      result.push(o)
    }
    return out(result)
  },
}

// ---------- HTML ----------
const escHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const DEFAULT_TABLE_STYLE = '<style>table { border-collapse: collapse; font-family: sans-serif; } th, td { border: 1px solid #ccc; padding: 6px 10px; text-align: left; } th { background: #f3f3f3; }</style>'

function cellText(v: unknown): string {
  if (v === undefined || v === null) return ''
  return escHtml(typeof v === 'object' ? JSON.stringify(v) : String(v))
}

const attrs = (s: unknown): string => {
  const t = text(s).trim()
  return t ? ` ${t}` : ''
}

const html: ItemsNodeExecutor = {
  async run(ctx) {
    const input = ctx.inputs[0]
    const op = ctx.param<string>('operation', 0, 'generateHtmlTemplate')
    if (op === 'generateHtmlTemplate') return out(input.map((_, i) => ({ json: { html: text(ctx.param('html', i, '')) }, pairedItem: { item: i } })))

    if (op === 'convertToHtmlTable') {
      const headers: string[] = []
      for (const it of input) for (const k of Object.keys(it.json)) if (!headers.includes(k)) headers.push(k)
      const custom = bool(ctx.param('options.customStyling', 0, false))
      const cap = bool(ctx.param('options.capitalize', 0, false))
      const caption = text(ctx.param('options.caption', 0, ''))
      const th = attrs(ctx.param('options.headerAttributes', 0, ''))
      const tr = attrs(ctx.param('options.rowAttributes', 0, ''))
      const td = attrs(ctx.param('options.cellAttributes', 0, ''))
      let t = `${custom ? '' : DEFAULT_TABLE_STYLE}<table${attrs(ctx.param('options.tableAttributes', 0, ''))}>`
      if (caption) t += `<caption>${escHtml(caption)}</caption>`
      t += `<thead><tr${tr}>${headers.map(h => `<th${th}>${escHtml(cap ? h.charAt(0).toUpperCase() + h.slice(1) : h)}</th>`).join('')}</tr></thead><tbody>`
      for (const it of input) t += `<tr${tr}>${headers.map(h => `<td${td}>${cellText(it.json[h])}</td>`).join('')}</tr>`
      t += '</tbody></table>'
      return out([{ json: { table: t }, pairedItem: allPaired(input.length) }])
    }

    const result: Item[] = []
    for (const [i, item] of input.entries()) {
      let source: string
      if (ctx.param<string>('sourceData', i, 'json') === 'binary') {
        const bp = text(ctx.param('binaryPropertyName', i, 'data'), 'data')
        const ref = item.binary?.[bp]
        if (!ref) throw new NodeError(`The item has no binary field "${bp}"`, { itemIndex: i })
        source = Buffer.from(await ctx.helpers.readBinary(ref)).toString('utf8')
      } else {
        const p = text(ctx.param('dataPropertyName', i, 'data'), 'data')
        const v = getPath(item.json, p)
        if (v === undefined || v === null) throw new NodeError(`The item has no field "${p}"`, { itemIndex: i, description: 'Set "JSON Property" to the field that holds the HTML.' })
        source = String(v)
      }
      const trim = bool(ctx.param('options.trimValues', i, true), true)
      const clean = bool(ctx.param('options.cleanUpText', i, true), true)
      const json: Obj = {}
      const root = parseHtml(source)
      for (const r of rowsOf<{ key?: string; cssSelector?: string; returnValue?: string; attribute?: string; skipSelectors?: string; returnArray?: boolean }>(ctx, 'extractionValues.values', i)) {
        if (!r.key || !r.cssSelector) continue
        try {
          const skip = fieldList(r.skipSelectors)
          const doc = skip.length ? parseHtml(source) : root
          for (const s of skip) doc.querySelectorAll(s).forEach(e => e.remove())
          const els = doc.querySelectorAll(r.cssSelector)
          const mode = r.returnValue ?? 'text'
          const vals = els.map(e => {
            let v: string | null
            if (mode === 'html') v = e.innerHTML
            else if (mode === 'attribute') v = e.getAttribute(text(r.attribute)) ?? null
            else if (mode === 'value') v = e.getAttribute('value') ?? e.text
            else v = e.text
            if (v === null) return null
            if (mode === 'text' && clean) v = v.replace(/\s+/g, ' ')
            return trim || (mode === 'text' && clean) ? v.trim() : v
          })
          if (bool(r.returnArray)) json[r.key] = vals
          else json[r.key] = vals.length ? vals.filter(v => v !== null).join(', ') : null
        } catch (e) {
          throw new NodeError(`The selector "${r.cssSelector}" could not be used: ${(e as Error).message}`, { itemIndex: i })
        }
      }
      result.push({ json, pairedItem: { item: i } })
    }
    return out(result)
  },
}

// ---------- XML ----------
const DEFAULT_XML_OPTS = { attrkey: '$', charkey: '_', explicitArray: false, explicitRoot: true, ignoreAttrs: false, mergeAttrs: true, normalize: false, normalizeTags: false, trim: false, headless: false, rootName: 'root', cdata: false }

function mapXml(v: unknown, f: (s: string) => string, k: (s: string) => string): unknown {
  if (Array.isArray(v)) return v.map(x => mapXml(x, f, k))
  if (isPlainObject(v)) return Object.fromEntries(Object.entries(v).map(([key, x]) => [k(key), mapXml(x, f, k)]))
  return typeof v === 'string' ? f(v) : v
}

const xml: ItemsNodeExecutor = {
  async run(ctx) {
    const mode = ctx.param<string>('mode', 0, 'xmlToJson')
    const result: Item[] = []
    for (const [i, item] of ctx.inputs[0].entries()) {
      const o = { ...DEFAULT_XML_OPTS }
      for (const k of Object.keys(DEFAULT_XML_OPTS) as (keyof typeof DEFAULT_XML_OPTS)[]) {
        const v = ctx.param<unknown>(`options.${k}`, i, DEFAULT_XML_OPTS[k])
        if (typeof DEFAULT_XML_OPTS[k] === 'boolean') (o as Obj)[k] = bool(v, DEFAULT_XML_OPTS[k] as boolean)
        else (o as Obj)[k] = text(v, DEFAULT_XML_OPTS[k] as string) || DEFAULT_XML_OPTS[k]
      }
      const prop = text(ctx.param('dataPropertyName', i, 'data'), 'data') || 'data'
      if (mode === 'jsonToxml') {
        let data: unknown = clone(item.json)
        if (o.cdata) data = wrapCdata(data, o.attrkey, o.charkey)
        const keys = Object.keys(data as Obj)
        if (!(keys.length === 1 && !Array.isArray((data as Obj)[keys[0]]))) data = { [o.rootName]: data }
        const builder = new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: '', attributesGroupName: o.attrkey, textNodeName: o.charkey, format: true, indentBy: '  ', suppressEmptyNode: false, cdataPropName: o.cdata ? '__cdata' : false })
        const body = String(builder.build(data)).trim()
        const json: Obj = { [prop]: (o.headless ? '' : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n') + body }
        const it: Item = { json, pairedItem: { item: i } }
        result.push(it)
        continue
      }
      const src = getPath(item.json, prop)
      if (typeof src !== 'string' || !src.trim()) throw new NodeError(`The field "${prop}" has no XML text`, { itemIndex: i, description: 'Set "Property Name" to the field that holds the XML.' })
      const parser = new XMLParser({
        ignoreAttributes: o.ignoreAttrs,
        attributeNamePrefix: '',
        ...(o.mergeAttrs ? {} : { attributesGroupName: o.attrkey }),
        textNodeName: o.charkey,
        parseTagValue: false,
        parseAttributeValue: false,
        trimValues: o.trim || o.normalize,
        ignoreDeclaration: true,
        ignorePiTags: true,
        ...(o.explicitArray ? { isArray: () => true } : {}),
      })
      let parsed: unknown
      try {
        parsed = parser.parse(src)
      } catch (e) {
        throw new NodeError(`The XML could not be read: ${(e as Error).message}`, { itemIndex: i })
      }
      if (o.normalize || o.normalizeTags) parsed = mapXml(parsed, s => (o.normalize ? s.replace(/\s+/g, ' ').trim() : s), k => (o.normalizeTags ? k.toLowerCase() : k))
      if (!o.explicitRoot && isPlainObject(parsed) && Object.keys(parsed).length === 1) parsed = (parsed as Obj)[Object.keys(parsed)[0]]
      result.push({ json: isPlainObject(parsed) ? parsed : { [o.charkey]: parsed }, pairedItem: { item: i } })
    }
    return out(result)
  },
}

function wrapCdata(v: unknown, attrkey: string, charkey: string): unknown {
  if (Array.isArray(v)) return v.map(x => wrapCdata(x, attrkey, charkey))
  if (isPlainObject(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === attrkey || k === charkey ? x : wrapCdata(x, attrkey, charkey)]))
  return typeof v === 'string' ? { __cdata: v } : v
}

// ---------- Markdown ----------
const stripTags = (s: string): string => {
  let previous: string
  do {
    previous = s
    s = s.replace(/<[^>]*>/g, '')
  } while (s !== previous)
  return s
}
const slug = (s: string): string => stripTags(s).toLowerCase().replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-')

const markdown: ItemsNodeExecutor = {
  async run(ctx) {
    const mode = ctx.param<string>('mode', 0, 'markdownToHtml')
    const result = ctx.inputs[0].map((item, i) => {
      const dest = text(ctx.param('destinationKey', i, 'data'), 'data') || 'data'
      let value: string
      if (mode === 'htmlToMarkdown') {
        const o = (k: string): string | undefined => {
          const v = ctx.param<unknown>(`options.${k}`, i, undefined)
          return v === undefined || v === null || v === '' ? undefined : String(v)
        }
        const td = new TurndownService({
          bulletListMarker: (o('bulletMarker') ?? '*') as '*',
          codeBlockStyle: (o('codeBlockStyle') ?? 'fenced') as 'fenced',
          emDelimiter: (o('emDelimiter') ?? '_') as '_',
          fence: (o('fence') ?? '```') as '```',
          headingStyle: (o('headingStyle') ?? 'atx') as 'atx',
          hr: o('hr') ?? '---',
          linkStyle: (o('linkStyle') ?? 'inlined') as 'inlined',
          linkReferenceStyle: (o('linkReferenceStyle') ?? 'full') as 'full',
          strongDelimiter: (o('strongDelimiter') ?? '**') as '**',
        })
        td.remove(['script', 'style'] as never)
        // Added rules win over turndown's own (an <img> rule included); remove() does not.
        const ignored = fieldList(o('ignore')).map(t => t.toLowerCase())
        if (ignored.length) td.addRule('ignored', { filter: node => ignored.includes(node.nodeName.toLowerCase()), replacement: () => '' })
        value = td.turndown(text(ctx.param('html', i, '')))
      } else {
        const flag = (k: string, d = false) => bool(ctx.param(`options.${k}`, i, d), d)
        let h = marked.parse(text(ctx.param('markdown', i, '')), { async: false, gfm: flag('tables') || flag('simpleLineBreaks'), breaks: flag('simpleLineBreaks') }) as string
        if (flag('openLinksInNewWindow')) h = h.replace(/<a href=/g, '<a target="_blank" rel="noopener noreferrer" href=')
        if (!flag('noHeaderId', true)) h = h.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, (_m, l, inner) => `<h${l} id="${slug(inner)}">${inner}</h${l}>`)
        if (flag('completeHTMLDocument')) h = `<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body>${h}</body></html>`
        value = h
      }
      const o: Item = { json: { ...clone(item.json), [dest]: value }, pairedItem: { item: i } }
      if (item.binary) o.binary = item.binary
      return o
    })
    return out(result)
  },
}

// ---------- JWT ----------
const keyFor = (alg: string, pem: string, forSign: boolean, itemIndex: number): Uint8Array | ReturnType<typeof createPrivateKey> => {
  if (alg.startsWith('HS')) return new TextEncoder().encode(pem)
  try {
    return forSign ? createPrivateKey(pem) : createPublicKey(pem)
  } catch (e) {
    throw new NodeError(`The ${forSign ? 'private' : 'public'} key is not valid PEM: ${(e as Error).message}`, { itemIndex })
  }
}

const jwt: ItemsNodeExecutor = {
  async run(ctx) {
    const op = ctx.param<string>('operation', 0, 'sign')
    const result: Item[] = []
    for (const [i, item] of ctx.inputs[0].entries()) {
      const alg = text(ctx.param('options.algorithm', i, 'HS256'), 'HS256')
      const complete = bool(ctx.param('options.complete', i, false))
      let json: Obj
      if (op === 'sign') {
        const secret = secretValue(ctx, ctx.param('secret', i, ''), 'Secret', i)
        const key = keyFor(alg, secret, true, i)
        const iat = Math.floor(ctx.now.getTime() / 1000)
        let payload: Obj
        if (bool(ctx.param('useJson', i, false))) payload = { ...parseJsonObject(ctx.param('claimsJson', i, '{}'), 'Payload claims', i) }
        else {
          payload = {}
          const c = (k: string) => ctx.param<unknown>(`claims.${k}`, i, undefined)
          const exp = c('expiresIn')
          if (!isEmpty(c('audience'))) payload.aud = text(c('audience'))
          if (!isEmpty(c('issuer'))) payload.iss = text(c('issuer'))
          if (!isEmpty(c('jwtid'))) payload.jti = text(c('jwtid'))
          if (!isEmpty(c('subject'))) payload.sub = text(c('subject'))
          if (!isEmpty(c('notBefore'))) payload.nbf = iat + num(c('notBefore'), 0)
          payload.exp = iat + num(exp, 3600)
        }
        if (payload.iat === undefined) payload.iat = iat
        const kid = text(ctx.param('options.kid', i, ''))
        try {
          json = { token: await new SignJWT(payload).setProtectedHeader({ alg, typ: 'JWT', ...(kid ? { kid } : {}) }).sign(key) }
        } catch (e) {
          throw new NodeError(`Signing failed: ${(e as Error).message}`, { itemIndex: i, description: `Check that the secret fits the ${alg} algorithm.` })
        }
      } else {
        const token = text(ctx.param('token', i, '')).trim()
        if (!token) throw new NodeError('The token is empty', { itemIndex: i })
        let payload: Obj
        try {
          payload = decodeJwt(token) as Obj
        } catch (e) {
          throw new NodeError(`The token could not be decoded: ${(e as Error).message}`, { itemIndex: i })
        }
        if (op === 'verify') {
          const key = keyFor(alg, secretValue(ctx, ctx.param('secret', i, ''), 'Secret', i), false, i)
          let at = ctx.now
          const exp = payload.exp
          const nbf = payload.nbf
          if (bool(ctx.param('options.ignoreExpiration', i, false)) && typeof exp === 'number' && at.getTime() >= exp * 1000) at = new Date((exp - 1) * 1000)
          if (bool(ctx.param('options.ignoreNotBefore', i, false)) && typeof nbf === 'number' && at.getTime() < nbf * 1000) at = new Date(nbf * 1000)
          try {
            await jwtVerify(token, key, { algorithms: [alg], currentDate: at, clockTolerance: num(ctx.param('options.clockTolerance', i, 0), 0) })
          } catch (e) {
            throw new NodeError(`The token is not valid: ${(e as Error).message}`, { itemIndex: i })
          }
        }
        json = complete ? { header: decodeProtectedHeader(token) as Obj, payload, signature: token.split('.')[2] ?? '' } : { payload }
      }
      result.push({ json, pairedItem: { item: i } })
    }
    return out(result)
  },
}

export const DATA_EXECUTORS: Record<string, ItemsNodeExecutor> = {
  'core.set': setNode,
  'core.renameKeys': renameKeys,
  'core.splitOut': splitOut,
  'core.aggregate': aggregate,
  'core.summarize': summarize,
  'core.sort': sort,
  'core.limit': limit,
  'core.removeDuplicates': removeDuplicates,
  'core.compareDatasets': compareDatasets,
  'core.dateTime': dateTime,
  'core.crypto': crypto,
  'core.html': html,
  'core.xml': xml,
  'core.markdown': markdown,
  'core.jwt': jwt,
}
