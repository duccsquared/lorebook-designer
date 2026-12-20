import { describe, expect, it } from 'vitest'
import { DEFAULT_SCAN_OPTIONS, scanLorebook, type ScanOptions } from '~/lorebook/activation'
import { checkKeywords } from '~/lorebook/checks'
import { createLorebook } from '~/lorebook/factory'
import { keyMatches } from '~/lorebook/matching'
import { applyOperations, type NewEntry } from '~/lorebook/operations'
import { bookTokens, countTokens } from '~/lorebook/tokens'
import type { Lorebook } from '~/lorebook/types'

function make(entries: (NewEntry & { id: string; parentId?: string })[]): Lorebook {
  return applyOperations(
    createLorebook({ name: 'Test' }),
    entries.map(({ parentId, ...entry }) => ({ type: 'create' as const, entry, parentId: parentId ?? null })),
  ).book
}
/** One "token" per word keeps the budget sums readable */
const words = (text: string) => text.split(/\s+/).filter(Boolean).length
const scan = (book: Lorebook, chat: string, options: Partial<ScanOptions> = {}) =>
  scanLorebook(book, chat, { ...DEFAULT_SCAN_OPTIONS, ...options }, words)
const ids = (result: ReturnType<typeof scan>) => result.activated.map((a) => a.entry.id)
const skips = (result: ReturnType<typeof scan>) => result.skipped.map((s) => [s.entry.id, s.reason])

describe('keyMatches', () => {
  const loose = { caseSensitive: false, matchWholeWords: true }
  it('matches single words whole, ignoring case', () => {
    expect(keyMatches('king', 'Long live the King!', loose)).toBe(true)
    expect(keyMatches('king', 'not to my liking', loose)).toBe(false)
    expect(keyMatches('king', 'the kingdom', { ...loose, matchWholeWords: false })).toBe(true)
    expect(keyMatches('King', 'the king', { ...loose, caseSensitive: true })).toBe(false)
  })
  it('matches phrases wherever they appear', () => {
    expect(keyMatches('silver moon', 'the Silver Moons rise', loose)).toBe(true)
  })
  it('treats punctuation in keys literally', () => {
    expect(keyMatches('T\'Seraa', 'Praise T\'Seraa.', loose)).toBe(true)
    expect(keyMatches('a.b', 'axb', loose)).toBe(false)
  })
  it('runs regular expression keys with their flags', () => {
    expect(keyMatches('/dragons?/i', 'DRAGONS!', loose)).toBe(true)
    expect(keyMatches('/dragons?/', 'DRAGONS!', loose)).toBe(false)
    expect(keyMatches('/d(/', 'see /d(/ here', { ...loose, matchWholeWords: false })).toBe(true)
  })
})

describe('scanLorebook', () => {
  it('activates on keywords within the scan depth, and constants always', () => {
    const book = make([
      { id: 'moon', keys: ['moon'], content: 'Moon lore' },
      { id: 'sun', keys: ['sun'], content: 'Sun lore' },
      { id: 'world', constant: true, content: 'World lore' },
    ])
    const result = scan(book, 'the sun rose\nnothing\nlook at the moon', { scanDepth: 2 })
    expect(ids(result).sort()).toEqual(['moon', 'world'])
    expect(result.tokens).toBe(4)
    expect(ids(scan(book, 'the sun rose\nnothing', { scanDepth: 2 })).sort()).toEqual(['sun', 'world'])
  })

  it('uses an entry\u2019s own scan depth', () => {
    const book = make([{ id: 'sun', keys: ['sun'], content: 'x', st: { scanDepth: 3 } }])
    expect(ids(scan(book, 'sun\na\nb', { scanDepth: 1 }))).toEqual(['sun'])
  })

  it('applies the four secondary keyword rules', () => {
    const logic = (selectiveLogic: number, chat: string) => {
      const book = make([{ id: 'e', keys: ['moon'], secondaryKeys: ['red', 'blue'], content: 'x', st: { selectiveLogic } }])
      return ids(scan(book, chat)).length === 1
    }
    const chats = ['moon', 'red moon', 'red blue moon']
    expect(chats.map((c) => logic(0, c))).toEqual([false, true, true]) // AND ANY
    expect(chats.map((c) => logic(1, c))).toEqual([true, true, false]) // NOT ALL
    expect(chats.map((c) => logic(2, c))).toEqual([true, false, false]) // NOT ANY
    expect(chats.map((c) => logic(3, c))).toEqual([false, false, true]) // AND ALL
  })

  it('follows mentions in other entries, unless recursion is off or blocked', () => {
    const entries = [
      { id: 'cow', keys: ['Bessie'], content: 'Bessie is friends with Rufus.' },
      { id: 'dog', keys: ['Rufus'], content: 'Rufus is a dog.' },
    ]
    const result = scan(make(entries), 'Bessie!')
    expect(ids(result)).toEqual(['cow', 'dog'])
    expect(result.activated[1]!.pass).toBe(1)
    expect(ids(scan(make(entries), 'Bessie!', { recursive: false }))).toEqual(['cow'])
    expect(ids(scan(make(entries), 'Bessie!', { maxRecursionSteps: 1 }))).toEqual(['cow'])
    expect(ids(scan(make([{ ...entries[0]!, st: { preventRecursion: true } }, entries[1]!]), 'Bessie!'))).toEqual(['cow'])
    expect(ids(scan(make([entries[0]!, { ...entries[1]!, st: { excludeRecursion: true } }]), 'Bessie!'))).toEqual(['cow'])
  })

  it('holds back entries delayed until recursion, level by level', () => {
    const book = make([
      { id: 'a', keys: ['start'], content: 'alpha' },
      { id: 'late', keys: ['start'], content: 'beta', st: { delayUntilRecursion: 2 } },
      { id: 'soon', keys: ['start'], content: 'gamma', st: { delayUntilRecursion: true } },
    ])
    const result = scan(book, 'start')
    const pass = Object.fromEntries(result.activated.map((a) => [a.entry.id, a.pass]))
    expect(pass.a).toBe(0)
    expect(pass.soon).toBeGreaterThan(0)
    expect(pass.late!).toBeGreaterThan(pass.soon!)
    expect(ids(scan(book, 'start', { recursive: false }))).toEqual(['a'])
  })

  it('fills the budget with constants first, then higher order, and stops at the first that does not fit', () => {
    const book = make([
      { id: 'low', keys: ['x'], content: 'one', st: { order: 1 } },
      { id: 'big', keys: ['x'], content: 'one two three four', st: { order: 50 } },
      { id: 'high', keys: ['x'], content: 'one two', st: { order: 100 } },
      { id: 'always', constant: true, content: 'one two', st: { order: 1 } },
      { id: 'free', keys: ['x'], content: 'one two three', st: { order: 0, ignoreBudget: true } },
    ])
    const result = scan(book, 'x', { tokenBudget: 5 })
    expect(ids(result)).toEqual(['free', 'always', 'high'])
    expect(skips(result).sort()).toEqual([['big', 'budget'], ['low', 'budget']])
    expect(result.overflowed).toBe(true)
  })

  it('lists activated entries in prompt order', () => {
    const book = make([
      { id: 'second', constant: true, content: 'b', st: { order: 200 } },
      { id: 'first', constant: true, content: 'a', st: { order: 10 } },
    ])
    expect(ids(scan(book, ''))).toEqual(['first', 'second'])
  })

  it('says why a matching entry was left out', () => {
    const book = make([
      { id: 'off', keys: ['x'], enabled: false, content: 'a' },
      { id: 'zero', keys: ['x'], content: 'a', st: { probability: 0 } },
      { id: 'later', keys: ['x'], content: 'a', st: { delay: 3 } },
      { id: 'second', keys: ['x'], secondaryKeys: ['y'], content: 'a' },
    ])
    expect(skips(scan(book, 'x')).sort()).toEqual([
      ['later', 'delay'],
      ['off', 'disabled'],
      ['second', 'secondary'],
      ['zero', 'probability'],
    ])
    expect(ids(scan(book, '1\n2\nx'))).toEqual(['later'])
  })

  it('fills in names and child summaries', () => {
    const book = make([
      { id: 'p', keys: ['{{char}}'], content: '{{user}} knows {{children}}' },
      { id: 'c', parentId: 'p', title: 'Kid', summary: 'small', content: 'x' },
    ])
    const result = scan(book, 'Mira waves', { charName: 'Mira', userName: 'Sam' })
    expect(result.activated[0]!.text).toBe('Sam knows - Kid: small')
  })

  it('notes a generation type limit only when it limits something', () => {
    const notes = (triggers: string[]) => scan(make([{ id: 'e', constant: true, content: 'a', st: { triggers } }]), '').activated[0]!.notes
    expect(notes(['continue'])).toEqual(['Only for these generation types: continue'])
    expect(notes(['normal', 'continue', 'impersonate', 'swipe', 'regenerate', 'quiet'])).toEqual([])
  })

  it('notes what it does not simulate', () => {
    const book = make([{ id: 'e', constant: true, content: 'a', st: { probability: 40, group: 'g', sticky: 2 } }])
    expect(scan(book, '').activated[0]!.notes).toHaveLength(3)
  })
})

describe('checkKeywords', () => {
  const titles = (book: Lorebook) => checkKeywords(book).map((f) => f.title)

  it('finds entries that cannot fire, broken patterns and weak keywords', () => {
    const book = make([
      { id: 'a', title: 'Silent', content: 'x' },
      { id: 'b', title: 'Broken', keys: ['/(/'] },
      { id: 'c', title: 'Weak', keys: ['ox', 'the', 'Zyl', 'zyl'] },
    ])
    expect(titles(book)).toEqual([
      'Silent can never activate',
      'Broken has a broken regular expression',
      'Weak has a very short keyword',
      'Weak uses a very common word',
      'Weak lists a keyword twice',
    ])
  })

  it('reports keywords that entries share or contain', () => {
    const book = make([
      { id: 'a', title: 'A', keys: ['moon'] },
      { id: 'b', title: 'B', keys: ['Moon'] },
      { id: 'c', title: 'C', keys: ['blood moon'] },
    ])
    const findings = checkKeywords(book)
    expect(findings.map((f) => f.title)).toEqual(['"moon" is shared by 2 entries', '"moon" is part of "blood moon"'])
    expect(findings[1]!.entryIds).toEqual(['a', 'b', 'c'])
  })

  it('ignores disabled entries and does not fault constant ones for having no keywords', () => {
    expect(checkKeywords(make([{ id: 'a', enabled: false }, { id: 'b', constant: true }]))).toEqual([])
  })
})

describe('token counts', () => {
  it('counts text, including special-token markers, as an estimate', () => {
    expect(countTokens('')).toBe(0)
    expect(countTokens('Hello world')).toBe(2)
    expect(countTokens('<|endoftext|>')).toBeGreaterThan(1)
  })
  it('totals enabled entries and the always-active ones', () => {
    const book = make([
      { id: 'a', content: 'Hello world', constant: true },
      { id: 'b', content: 'Hello world' },
      { id: 'c', content: 'Hello world', enabled: false },
    ])
    expect(bookTokens(book)).toEqual({ total: 4, constant: 2 })
  })
})
