// A small ICU MessageFormat checker: syntax, argument and tag names, and what our catalogs do not allow.
// No dependencies, so the convention check can run it anywhere.

const PLURAL_KEYS = new Set(['zero', 'one', 'two', 'few', 'many', 'other'])
const FORMATTED = new Set(['number', 'date', 'time'])
const NAME = /[A-Za-z_][\w]*/y
const TAG = /<([A-Za-z][\w-]*)\s*(\/?)>/y

export function parseMessage(message) {
  const args = new Set()
  const tags = new Set()
  const errors = []
  let i = 0
  let broken = false

  // The first syntax error stops the parse: what follows it would only be noise.
  const fail = text => {
    if (!broken) errors.push(`${text} at ${i}`)
    broken = true
    i = message.length
  }
  const space = () => {
    while (/\s/.test(message[i] ?? '')) i++
  }
  const word = (pattern = NAME) => {
    pattern.lastIndex = i
    const found = pattern.exec(message)
    if (!found) return ''
    i = pattern.lastIndex
    return found[0]
  }
  const expect = char => {
    if (message[i] !== char) return fail(`expected "${char}"`)
    i++
  }

  // An apostrophe quotes only before syntax characters; otherwise it is itself ("don't").
  function quoted(inPlural) {
    const next = message[i + 1]
    if (next === "'") {
      i += 2
      return
    }
    if (next === '{' || next === '}' || next === '<' || next === '>' || (inPlural && next === '#')) {
      const end = message.indexOf("'", i + 2)
      i = end === -1 ? message.length : end + 1
      return
    }
    i++
  }

  function branches(type) {
    const keys = []
    space()
    if (type !== 'select' && message.startsWith('offset:', i)) {
      i += 7
      space()
      if (!word(/\d+/y)) return fail('offset needs a number')
      space()
    }
    while (i < message.length && message[i] !== '}') {
      const key = word(type === 'select' ? /[^\s{}]+/y : /=\d+|[a-z]+/y)
      if (!key) return fail(`bad ${type} key`)
      if (type !== 'select' && !key.startsWith('=') && !PLURAL_KEYS.has(key)) return fail(`unknown ${type} key "${key}"`)
      keys.push(key)
      space()
      expect('{')
      body(type === 'select' ? false : true, true, null)
      expect('}')
      space()
    }
    if (!keys.includes('other')) return fail(`${type} needs an "other" branch`)
    expect('}')
  }

  function argument() {
    i++
    space()
    const name = word(/[^\s{},<>#']+/y)
    if (!name) return fail('empty argument')
    args.add(name)
    space()
    if (message[i] === '}') return void i++
    if (message[i] !== ',') return fail('expected "," or "}"')
    i++
    space()
    const type = word(/[a-z]+/y)
    space()
    if (type === 'plural' || type === 'selectordinal' || type === 'select') {
      expect(',')
      return branches(type)
    }
    if (!FORMATTED.has(type)) return fail(`unknown argument type "${type}"`)
    errors.push(`{${name}, ${type}} is not allowed: format the value in code and pass it as {${name}}`)
    let depth = 0
    for (; i < message.length; i++) {
      if (message[i] === '{') depth++
      else if (message[i] === '}') {
        if (depth === 0) break
        depth--
      }
    }
    expect('}')
  }

  function tag(inPlural) {
    TAG.lastIndex = i
    const found = TAG.exec(message)
    if (!found) return fail('malformed tag')
    i = TAG.lastIndex
    tags.add(found[1])
    if (found[2]) return
    body(inPlural, false, found[1])
    const close = `</${found[1]}>`
    if (!message.startsWith(close, i)) return fail(`<${found[1]}> is not closed`)
    i += close.length
  }

  function body(inPlural, nested, openTag) {
    while (i < message.length) {
      const char = message[i]
      if (char === "'") quoted(inPlural)
      else if (char === '{') argument()
      else if (char === '}') {
        if (nested) return
        return fail('unmatched "}"')
      } else if (char === '#' && inPlural) {
        errors.push('"#" is not allowed: it writes native digits in some languages, use {count}')
        i++
      } else if (char === '<' && message[i + 1] === '/') {
        if (openTag) return
        return fail('closing tag without an opening one')
      } else if (char === '<' && /[A-Za-z]/.test(message[i + 1] ?? '')) tag(inPlural)
      else i++
    }
    if (nested) fail('unclosed "{"')
  }

  body(false, false, null)
  return { args, tags, errors }
}
