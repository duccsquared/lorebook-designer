import type { Entry, Lorebook } from './types'

export const CHILDREN_PLACEHOLDER = '{{children}}'
const PLACEHOLDER_PATTERN = /\{\{\s*children\s*\}\}/gi

export type ChildIndex = Map<string | null, Entry[]>

const bySiblingOrder = (a: Entry, b: Entry) => a.sortIndex - b.sortIndex || a.uid - b.uid

/** Entries grouped by parent (null = top level), each group in sibling order */
export function buildChildIndex(book: Lorebook): ChildIndex {
  const index: ChildIndex = new Map()
  for (const entry of Object.values(book.entries)) {
    const siblings = index.get(entry.parentId)
    if (siblings) siblings.push(entry)
    else index.set(entry.parentId, [entry])
  }
  for (const siblings of index.values()) siblings.sort(bySiblingOrder)
  return index
}

export function childrenOf(book: Lorebook, parentId: string | null): Entry[] {
  return buildChildIndex(book).get(parentId) ?? []
}

/** The entry and everything below it, parents before children */
export function subtreeOf(book: Lorebook, id: string, index = buildChildIndex(book)): Entry[] {
  const root = book.entries[id]
  if (!root) return []
  const result: Entry[] = []
  const stack = [root]
  while (stack.length) {
    const entry = stack.pop() as Entry
    result.push(entry)
    const children = index.get(entry.id) ?? []
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i] as Entry)
  }
  return result
}

/** All entries in tree order (parents before children, siblings in order) */
export function inTreeOrder(book: Lorebook, index = buildChildIndex(book)): Entry[] {
  const result: Entry[] = []
  const stack = [...(index.get(null) ?? [])].reverse()
  while (stack.length) {
    const entry = stack.pop() as Entry
    result.push(entry)
    const children = index.get(entry.id) ?? []
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i] as Entry)
  }
  return result
}

export function ancestorsOf(book: Lorebook, id: string): Entry[] {
  const result: Entry[] = []
  const seen = new Set<string>([id])
  let current = book.entries[id]
  while (current?.parentId) {
    const parent = book.entries[current.parentId]
    if (!parent || seen.has(parent.id)) break
    seen.add(parent.id)
    result.push(parent)
    current = parent
  }
  return result
}

/** True when `id` is `ancestorId` itself or lies somewhere below it */
export function isInSubtree(book: Lorebook, id: string, ancestorId: string): boolean {
  if (id === ancestorId) return true
  return ancestorsOf(book, id).some((entry) => entry.id === ancestorId)
}

export function hasPlaceholder(content: string): boolean {
  PLACEHOLDER_PATTERN.lastIndex = 0
  return PLACEHOLDER_PATTERN.test(content)
}

/**
 * Replace {{children}} with one line per enabled direct child that has a summary:
 * "- Title: summary". One level only, so it can never loop.
 */
export function expandContent(book: Lorebook, entry: Entry, index?: ChildIndex): string {
  if (!hasPlaceholder(entry.content)) return entry.content
  const children = (index ?? buildChildIndex(book)).get(entry.id) ?? []
  const lines = children
    .filter((child) => child.enabled && child.summary.trim() !== '')
    .map((child) => `- ${child.title.trim() || '(untitled)'}: ${child.summary.trim().replace(/\s+/g, ' ')}`)
  const expansion = lines.join('\n')
  return entry.content.replace(PLACEHOLDER_PATTERN, () => expansion)
}
