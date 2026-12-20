import { CHILDREN_PLACEHOLDER, ancestorsOf, childrenOf, hasPlaceholder } from './hierarchy'
import type { EntryPatch, NewEntry, Operation } from './operations'
import type { Entry, Lorebook } from './types'
import { newId } from './util'

/** Create an entry under `parentId` (null = top level), at the end unless an index is given */
export function createEntryOperation(
  parentId: string | null,
  fields: NewEntry = {},
  index?: number,
): { operation: Operation; id: string } {
  const id = fields.id ?? newId()
  const operation: Operation = { type: 'create', entry: { ...fields, id }, parentId }
  if (index !== undefined) operation.index = index
  return { operation, id }
}

/** A copy of an entry (not its children) placed right after it */
export function duplicateEntryOperation(book: Lorebook, id: string): { operation: Operation; id: string } | null {
  const source = book.entries[id]
  if (!source) return null
  const siblings = childrenOf(book, source.parentId)
  const { displayIndex: _displayIndex, ...st } = source.st
  return createEntryOperation(
    source.parentId,
    {
      title: `${source.title || 'Untitled'} (copy)`,
      content: source.content,
      summary: source.summary,
      summarySourceHash: source.summarySourceHash,
      keys: [...source.keys],
      secondaryKeys: [...source.secondaryKeys],
      enabled: source.enabled,
      constant: source.constant,
      tags: [...source.tags],
      links: [...source.links],
      templateId: source.templateId,
      st,
    },
    siblings.findIndex((entry) => entry.id === id) + 1,
  )
}

/** Add {{children}} to the end of an entry's text, if it is not there already */
export function addChildrenPlaceholderPatch(entry: Entry): EntryPatch | null {
  if (hasPlaceholder(entry.content)) return null
  const separator = entry.content.trim() === '' ? '' : entry.content.endsWith('\n') ? '\n' : '\n\n'
  return { content: `${entry.content}${separator}${CHILDREN_PLACEHOLDER}` }
}

/** "Country › City": the entry's title preceded by its parents' titles */
export function pathLabel(book: Lorebook, entry: Entry): string {
  const names = [...ancestorsOf(book, entry.id).reverse(), entry].map((e) => e.title.trim() || 'Untitled')
  return names.join(' \u203a ')
}

/** Entries that list `id` as a related entry */
export function linkedFrom(book: Lorebook, id: string): Entry[] {
  return Object.values(book.entries)
    .filter((entry) => entry.links.includes(id))
    .sort((a, b) => a.title.localeCompare(b.title))
}
