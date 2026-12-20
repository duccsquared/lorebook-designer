import { countTokens as count } from 'gpt-tokenizer/encoding/cl100k_base'
import { buildChildIndex, expandContent } from './hierarchy'
import type { Lorebook } from './types'

const cache = new Map<string, number>()
const CACHE_LIMIT = 2000

/** An estimate: every model splits text a little differently */
export function countTokens(text: string): number {
  if (text === '') return 0
  let tokens = cache.get(text)
  if (tokens === undefined) {
    // Special-token markers typed into an entry are counted as ordinary text
    tokens = count(text, { disallowedSpecial: new Set() })
    if (cache.size >= CACHE_LIMIT) cache.clear()
    cache.set(text, tokens)
  }
  return tokens
}

export interface BookTokens {
  /** All enabled entries, with {{children}} filled in */
  total: number
  /** Enabled entries that are always active */
  constant: number
}

export function bookTokens(book: Lorebook): BookTokens {
  const index = buildChildIndex(book)
  const totals: BookTokens = { total: 0, constant: 0 }
  for (const entry of Object.values(book.entries)) {
    if (!entry.enabled) continue
    const tokens = countTokens(expandContent(book, entry, index))
    totals.total += tokens
    if (entry.constant) totals.constant += tokens
  }
  return totals
}
