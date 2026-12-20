/*
 * Keyword matching, written from SillyTavern's documentation
 * (docs.sillytavern.app/usage/core-concepts/worldinfo). No SillyTavern code is used.
 */

export interface MatchOptions {
  caseSensitive: boolean
  matchWholeWords: boolean
}

const REGEX_KEY = /^\/([\s\S]+)\/([dgimsuvy]*)$/

/** A key written as /pattern/flags. Returns null for plain keys and for patterns that do not compile. */
export function parseRegexKey(key: string): RegExp | null {
  const parts = REGEX_KEY.exec(key.trim())
  if (!parts) return null
  try {
    return new RegExp(parts[1]!, parts[2])
  } catch {
    return null
  }
}

export const looksLikeRegex = (key: string): boolean => REGEX_KEY.test(key.trim())

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function keyMatches(key: string, text: string, options: MatchOptions): boolean {
  const trimmed = key.trim()
  if (trimmed === '' || text === '') return false

  const regex = parseRegexKey(trimmed)
  if (regex) {
    regex.lastIndex = 0
    return regex.test(text)
  }

  const needle = options.caseSensitive ? trimmed : trimmed.toLowerCase()
  const haystack = options.caseSensitive ? text : text.toLowerCase()
  // Whole-word matching applies to single words; a phrase matches wherever it appears
  if (options.matchWholeWords && !/\s/.test(needle)) {
    return new RegExp(`(?:^|\\W)${escapeRegex(needle)}(?:$|\\W)`).test(haystack)
  }
  return haystack.includes(needle)
}
