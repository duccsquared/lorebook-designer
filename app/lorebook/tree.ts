import { buildChildIndex, isInSubtree, type ChildIndex } from './hierarchy'
import type { Operation } from './operations'
import type { Entry, Lorebook } from './types'

export interface TreeRow {
  entry: Entry
  depth: number
  /** Position among its siblings, starting at 1 */
  position: number
  siblingCount: number
  /** Whether it has children that could be shown (with a filter active: matching ones) */
  hasChildren: boolean
  childCount: number
  expanded: boolean
}

/**
 * The tree as a flat list of the rows that are currently shown.
 * With `visible` set (a search or filter), only those entries are listed and
 * every parent of a match is open, whatever `expanded` says.
 */
export function flattenTree(
  book: Lorebook,
  expanded: ReadonlySet<string>,
  visible: ReadonlySet<string> | null = null,
  index: ChildIndex = buildChildIndex(book),
): TreeRow[] {
  const rows: TreeRow[] = []
  const shown = (entries: Entry[]) => (visible ? entries.filter((entry) => visible.has(entry.id)) : entries)

  const walk = (parentId: string | null, depth: number) => {
    const siblings = shown(index.get(parentId) ?? [])
    siblings.forEach((entry, i) => {
      const children = shown(index.get(entry.id) ?? [])
      const isOpen = children.length > 0 && (visible !== null || expanded.has(entry.id))
      rows.push({
        entry,
        depth,
        position: i + 1,
        siblingCount: siblings.length,
        hasChildren: children.length > 0,
        childCount: children.length,
        expanded: isOpen,
      })
      if (isOpen) walk(entry.id, depth + 1)
    })
  }
  walk(null, 0)
  return rows
}

/** Ids of every entry that has children */
export function parentIds(book: Lorebook): Set<string> {
  const ids = new Set<string>()
  for (const entry of Object.values(book.entries)) if (entry.parentId) ids.add(entry.parentId)
  return ids
}

/** Open every parent of an entry, so the entry is visible in the tree */
export function withAncestorsExpanded(book: Lorebook, id: string, expanded: ReadonlySet<string>): Set<string> {
  const next = new Set(expanded)
  let current = book.entries[id]
  const seen = new Set<string>()
  while (current?.parentId && !seen.has(current.id)) {
    seen.add(current.id)
    next.add(current.parentId)
    current = book.entries[current.parentId]
  }
  return next
}

export type DropPosition = 'before' | 'after' | 'inside'

/**
 * The operation for dropping `dragId` onto `targetId` (null = the empty area, which
 * means the end of the top level). Returns null when the drop would do nothing or
 * would put an entry inside itself.
 */
export function dropToOperation(
  book: Lorebook,
  dragId: string,
  targetId: string | null,
  position: DropPosition,
): Operation | null {
  const dragged = book.entries[dragId]
  if (!dragged) return null
  const index = buildChildIndex(book)

  let parentId: string | null
  let at: number | undefined
  if (targetId === null || position === 'inside') {
    parentId = targetId
    at = undefined
  } else {
    const target = book.entries[targetId]
    if (!target || targetId === dragId) return null
    parentId = target.parentId
    const siblings = (index.get(parentId) ?? []).filter((entry) => entry.id !== dragId)
    at = siblings.findIndex((entry) => entry.id === targetId) + (position === 'after' ? 1 : 0)
  }

  if (parentId !== null && isInSubtree(book, parentId, dragId)) return null

  const siblings = (index.get(parentId) ?? []).filter((entry) => entry.id !== dragId)
  const finalIndex = at ?? siblings.length
  const currentIndex = (index.get(dragged.parentId) ?? []).findIndex((entry) => entry.id === dragId)
  if (dragged.parentId === parentId && currentIndex === finalIndex) return null

  return at === undefined ? { type: 'move', id: dragId, parentId } : { type: 'move', id: dragId, parentId, index: at }
}
