import { ancestorsOf } from './hierarchy'
import { summaryStatuses } from './summary'
import type { Entry, Lorebook } from './types'

export interface EntryFilters {
  /** Words that must all appear somewhere in the entry (any case) */
  query: string
  constant: boolean
  disabled: boolean
  noKeywords: boolean
  staleSummary: boolean
  tag: string | null
}

export const NO_FILTERS: EntryFilters = {
  query: '',
  constant: false,
  disabled: false,
  noKeywords: false,
  staleSummary: false,
  tag: null,
}

export function hasActiveFilters(filters: EntryFilters): boolean {
  return (
    filters.query.trim() !== '' ||
    filters.constant ||
    filters.disabled ||
    filters.noKeywords ||
    filters.staleSummary ||
    filters.tag !== null
  )
}

export interface SearchResult {
  /** Entries that match */
  matches: Set<string>
  /** Matches plus their parents, so a match is always shown in its place in the tree */
  visible: Set<string>
}

function searchText(entry: Entry): string {
  return [entry.title, entry.content, entry.summary, ...entry.keys, ...entry.secondaryKeys, ...entry.tags]
    .join('\n')
    .toLowerCase()
}

/** Returns null when no search or filter is active (everything is shown) */
export function searchEntries(book: Lorebook, filters: EntryFilters): SearchResult | null {
  if (!hasActiveFilters(filters)) return null
  const words = filters.query.toLowerCase().split(/\s+/).filter(Boolean)
  const statuses = filters.staleSummary ? summaryStatuses(book) : null

  const matches = new Set<string>()
  for (const entry of Object.values(book.entries)) {
    if (filters.constant && !entry.constant) continue
    if (filters.disabled && entry.enabled) continue
    if (filters.noKeywords && (entry.keys.length > 0 || entry.constant)) continue
    if (statuses && statuses.get(entry.id) !== 'stale') continue
    if (filters.tag !== null && !entry.tags.includes(filters.tag)) continue
    if (words.length > 0) {
      const text = searchText(entry)
      if (!words.every((word) => text.includes(word))) continue
    }
    matches.add(entry.id)
  }

  const visible = new Set(matches)
  for (const id of matches) for (const ancestor of ancestorsOf(book, id)) visible.add(ancestor.id)
  return { matches, visible }
}

/** Every tag used in the lorebook, sorted */
export function allTags(book: Lorebook): string[] {
  const tags = new Set<string>()
  for (const entry of Object.values(book.entries)) for (const tag of entry.tags) tags.add(tag)
  return [...tags].sort((a, b) => a.localeCompare(b))
}

