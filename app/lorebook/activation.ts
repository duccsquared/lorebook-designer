/*
 * A simulation of which entries SillyTavern would add to the prompt, written from
 * its documentation. Random and chat-history effects (probability, inclusion
 * groups, sticky, cooldown, vector matching, character filters) are not simulated;
 * entries affected by them carry a note.
 */
import { buildChildIndex, expandContent, inTreeOrder } from './hierarchy'
import { keyMatches, type MatchOptions } from './matching'
import type { Entry, Lorebook } from './types'

export interface ScanOptions extends MatchOptions {
  /** How many of the latest messages are searched for keywords */
  scanDepth: number
  tokenBudget: number
  recursive: boolean
  /** Total number of scanning passes allowed; 0 = no limit */
  maxRecursionSteps: number
  /** Names that replace {{char}} and {{user}} */
  charName: string
  userName: string
}

export const DEFAULT_SCAN_OPTIONS: ScanOptions = {
  scanDepth: 2,
  tokenBudget: 2048,
  recursive: true,
  maxRecursionSteps: 0,
  caseSensitive: false,
  matchWholeWords: true,
  charName: '',
  userName: '',
}

export interface Activated {
  entry: Entry
  tokens: number
  text: string
  /** Why it fired */
  reason: 'constant' | 'keyword'
  /** The keys that matched */
  matched: string[]
  /** 0 = found in the messages; 1 and up = found through other entries' text */
  pass: number
  notes: string[]
}

export type SkipReason = 'disabled' | 'budget' | 'secondary' | 'delay' | 'probability'

export interface Skipped {
  entry: Entry
  reason: SkipReason
  matched: string[]
}

export interface ScanResult {
  /** In the order they are placed in the prompt: lower order first */
  activated: Activated[]
  /** Entries whose keywords matched (or that are always active) but that were left out */
  skipped: Skipped[]
  tokens: number
  overflowed: boolean
}

/** One message per non-empty line, oldest first */
export function splitMessages(chat: string): string[] {
  return chat.split(/\r?\n/).filter((line) => line.trim() !== '')
}

function substitute(text: string, options: ScanOptions): string {
  let result = text
  if (options.charName) result = result.replace(/\{\{char\}\}/gi, () => options.charName)
  if (options.userName) result = result.replace(/\{\{user\}\}/gi, () => options.userName)
  return result
}

/** The level of "delay until recursion": 0 = not delayed */
const delayLevel = (entry: Entry): number => {
  const value = entry.st.delayUntilRecursion
  return value === true ? 1 : typeof value === 'number' && value > 0 ? value : 0
}

interface Hit {
  reason: 'constant' | 'keyword'
  matched: string[]
  /** The primary key matched but the secondary keys ruled it out */
  blocked: boolean
}

function findHit(entry: Entry, text: string, options: ScanOptions): Hit | null {
  if (entry.constant) return { reason: 'constant', matched: [], blocked: false }
  const match: MatchOptions = {
    caseSensitive: entry.st.caseSensitive ?? options.caseSensitive,
    matchWholeWords: entry.st.matchWholeWords ?? options.matchWholeWords,
  }
  const matches = (key: string) => keyMatches(substitute(key, options), text, match)

  const primary = entry.keys.filter(matches)
  if (primary.length === 0) return null

  const secondaryKeys = entry.secondaryKeys.filter((key) => key.trim() !== '')
  if (!entry.st.selective || secondaryKeys.length === 0) return { reason: 'keyword', matched: primary, blocked: false }

  const secondary = secondaryKeys.filter(matches)
  const any = secondary.length > 0
  const all = secondary.length === secondaryKeys.length
  // 0 AND ANY, 1 NOT ALL, 2 NOT ANY, 3 AND ALL
  const passes = [any, !all, !any, all][entry.st.selectiveLogic] ?? any
  return { reason: 'keyword', matched: [...primary, ...secondary], blocked: !passes }
}

const GENERATION_TYPES = ['normal', 'continue', 'impersonate', 'swipe', 'regenerate', 'quiet']

function notesFor(entry: Entry): string[] {
  const notes: string[] = []
  const { st } = entry
  if (st.useProbability && st.probability !== null && st.probability < 100) notes.push(`${st.probability}% chance`)
  if (st.group.trim()) notes.push(`Group "${st.group}": only one entry of the group is used`)
  if (st.sticky) notes.push(`Stays active for ${st.sticky} messages`)
  if (st.cooldown) notes.push(`Cooldown of ${st.cooldown} messages`)
  if (st.vectorized) notes.push('Also matched by similarity')
  if (st.characterFilter && (st.characterFilter.names.length || st.characterFilter.tags.length)) {
    notes.push('Limited to certain characters')
  }
  // Listing every type is the same as no limit
  if (st.triggers.length && !GENERATION_TYPES.every((type) => st.triggers.includes(type))) {
    notes.push(`Only for these generation types: ${st.triggers.join(', ')}`)
  }
  if (st.position === 7) notes.push('Outlet: only placed where {{outlet::…}} asks for it')
  return notes
}

export function scanLorebook(
  book: Lorebook,
  chat: string,
  options: ScanOptions,
  countTokens: (text: string) => number,
): ScanResult {
  const messages = splitMessages(chat)
  const index = buildChildIndex(book)
  const entries = inTreeOrder(book, index)

  const activated: Activated[] = []
  const skipped = new Map<string, Skipped>()
  const done = new Set<string>()
  const recursionTexts: string[] = []
  let tokens = 0
  let overflowed = false

  const messageText = (depth: number) => (depth > 0 ? messages.slice(-depth).join('\n') : '')
  const levels = [...new Set(entries.map(delayLevel).filter((level) => level > 0))].sort((a, b) => a - b)
  let openLevel = 0

  for (let pass = 0; ; pass++) {
    const found: { entry: Entry; hit: Hit }[] = []

    for (const entry of entries) {
      if (done.has(entry.id)) continue
      const level = delayLevel(entry)
      if (level > 0 && (pass === 0 || level > openLevel)) continue

      let text = messageText(entry.st.scanDepth ?? options.scanDepth)
      // Entries marked "not triggered by other entries" only ever see the messages
      if (pass > 0 && !entry.st.excludeRecursion) text = [text, ...recursionTexts].filter(Boolean).join('\n')

      const hit = findHit(entry, text, options)
      if (!hit) continue

      const skip = (reason: SkipReason) => skipped.set(entry.id, { entry, reason, matched: hit.matched })
      if (hit.blocked) skip('secondary')
      else if (!entry.enabled) skip('disabled')
      else if (entry.st.delay && messages.length < entry.st.delay) skip('delay')
      else if (entry.st.useProbability && entry.st.probability === 0) skip('probability')
      else found.push({ entry, hit })
    }

    // When the budget is limited: always-active entries first, then higher order
    found.sort(
      (a, b) =>
        Number(b.entry.constant) - Number(a.entry.constant) ||
        b.entry.st.order - a.entry.st.order ||
        a.entry.uid - b.entry.uid,
    )

    let added = false
    for (const { entry, hit } of found) {
      done.add(entry.id)
      const text = substitute(expandContent(book, entry, index), options)
      const size = countTokens(text)
      if (!entry.st.ignoreBudget && (overflowed || tokens + size > options.tokenBudget)) {
        overflowed = true
        skipped.set(entry.id, { entry, reason: 'budget', matched: hit.matched })
        continue
      }
      tokens += size
      skipped.delete(entry.id)
      activated.push({ entry, tokens: size, text, reason: hit.reason, matched: hit.matched, pass, notes: notesFor(entry) })
      if (!entry.st.preventRecursion && text.trim() !== '') {
        recursionTexts.push(text)
        added = true
      }
    }

    if (!options.recursive) break
    if (options.maxRecursionSteps > 0 && pass + 1 >= options.maxRecursionSteps) break
    if (!added) {
      // Nothing new to search: open the next "delay until recursion" level, if any
      const next = levels.find((level) => level > openLevel)
      if (next === undefined) break
      openLevel = next
    } else if (pass === 0 && openLevel === 0 && levels.length) {
      openLevel = levels[0]!
    }
  }

  activated.sort((a, b) => a.entry.st.order - b.entry.st.order || a.entry.uid - b.entry.uid)
  return { activated, skipped: [...skipped.values()], tokens, overflowed }
}
