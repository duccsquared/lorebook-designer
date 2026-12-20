import { buildChildIndex, expandContent, type ChildIndex } from './hierarchy'
import type { EntryPatch } from './operations'
import type { Entry, Lorebook } from './types'
import { hashString } from './util'

export type SummaryStatus = 'none' | 'fresh' | 'stale'

/** Hash of the entry's text as it would be exported, with {{children}} filled in */
export function expandedHash(book: Lorebook, entry: Entry, index?: ChildIndex): string {
  return hashString(expandContent(book, entry, index))
}

/**
 * - none: no summary written
 * - fresh: the summary was written or confirmed against the entry's current text
 * - stale: the text (or a child summary it includes) changed since, or the summary was never confirmed
 */
export function summaryStatus(book: Lorebook, entry: Entry, index?: ChildIndex): SummaryStatus {
  if (entry.summary.trim() === '') return 'none'
  return entry.summarySourceHash === expandedHash(book, entry, index) ? 'fresh' : 'stale'
}

export function summaryStatuses(book: Lorebook): Map<string, SummaryStatus> {
  const index = buildChildIndex(book)
  const statuses = new Map<string, SummaryStatus>()
  for (const entry of Object.values(book.entries)) statuses.set(entry.id, summaryStatus(book, entry, index))
  return statuses
}

/** Changes for typing a summary: it counts as confirmed against the current text */
export function summaryEditPatch(book: Lorebook, entry: Entry, text: string): EntryPatch {
  return { summary: text, summarySourceHash: text.trim() === '' ? null : expandedHash(book, entry) }
}

/** Changes for confirming that the summary still matches the text */
export function markSummaryFreshPatch(book: Lorebook, entry: Entry): EntryPatch {
  return { summarySourceHash: expandedHash(book, entry) }
}
