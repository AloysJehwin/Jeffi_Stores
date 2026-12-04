// Message trees: English fallback and namespace nesting. Platform neutral.
export type Messages = { [key: string]: string | Messages }

function isTree(value: unknown): value is Messages {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** English with the translation over it, plus the key paths the translation lacks. */
export function mergeWithFallback(
  english: Messages,
  translation: Messages | null | undefined,
  prefix = '',
): { messages: Messages; missing: string[] } {
  const messages: Messages = {}
  const missing: string[] = []
  for (const [key, source] of Object.entries(english)) {
    const path = prefix ? `${prefix}.${key}` : key
    const own = translation?.[key]
    if (isTree(source)) {
      const child = mergeWithFallback(source, isTree(own) ? own : undefined, path)
      messages[key] = child.messages
      missing.push(...child.missing)
    } else if (typeof own === 'string' && own !== '') {
      messages[key] = own
    } else {
      messages[key] = source
      missing.push(path)
    }
  }
  return { messages, missing }
}

/** `admin.orders` content as { admin: { orders: content } }. */
export function nestNamespace(namespace: string, content: Messages): Messages {
  return namespace.split('.').reduceRight<Messages>((inner, part) => ({ [part]: inner }), content)
}

export function mergeTrees(base: Messages, over: Messages): Messages {
  const out: Messages = { ...base }
  for (const [key, value] of Object.entries(over)) {
    const current = out[key]
    out[key] = isTree(value) && isTree(current) ? mergeTrees(current, value) : value
  }
  return out
}

/** Only the named namespaces of a loaded tree, in the same shape. */
export function pickNamespaces(messages: Messages, namespaces: readonly string[]): Messages {
  return [...new Set(namespaces)].reduce<Messages>((out, namespace) => {
    const content = namespace.split('.').reduce<Messages | string | undefined>((node, part) => (isTree(node) ? node[part] : undefined), messages)
    return isTree(content) ? mergeTrees(out, nestNamespace(namespace, content)) : out
  }, {})
}
