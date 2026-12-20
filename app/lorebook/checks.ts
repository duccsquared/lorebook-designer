/* Keyword problems that can be found without AI */
import { inTreeOrder } from './hierarchy'
import { keyMatches, looksLikeRegex, parseRegexKey } from './matching'
import type { Entry, Lorebook } from './types'

export type Severity = 'problem' | 'warning' | 'info'

export interface Finding {
  severity: Severity
  title: string
  detail: string
  /** The entries concerned */
  entryIds: string[]
}

const COMMON_WORDS = new Set(
  ('a an and are as at be but by can do for from go had has have he her him his how i if in is it its man me my new no not now of on ' +
    'old one or our out say see she so that the their them then there they this time to up us was way we what when who will with ' +
    'world would you your day good great year people thing place city house room king home here look come get make know take').split(' '),
)

/** Scripts written without spaces between words, where one or two characters can be a whole word */
const NO_SPACE_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u

const name = (entry: Entry) => entry.title.trim() || 'Untitled'
const quote = (list: string[]) => list.map((item) => `"${item}"`).join(', ')

export function checkKeywords(book: Lorebook): Finding[] {
  const findings: Finding[] = []
  const entries = inTreeOrder(book).filter((entry) => entry.enabled)
  const add = (severity: Severity, title: string, detail: string, entryIds: string[]) =>
    findings.push({ severity, title, detail, entryIds })

  /** lower-cased plain key -> the entries using it */
  const owners = new Map<string, { key: string; ids: Set<string> }>()

  for (const entry of entries) {
    const keys = entry.keys.map((key) => key.trim()).filter(Boolean)
    const allKeys = [...keys, ...entry.secondaryKeys.map((key) => key.trim()).filter(Boolean)]

    if (!entry.constant && keys.length === 0 && !entry.st.vectorized) {
      add('problem', `${name(entry)} can never activate`, 'It has no keywords and is not always active.', [entry.id])
    }

    const broken = allKeys.filter((key) => looksLikeRegex(key) && !parseRegexKey(key))
    if (broken.length) {
      add('problem', `${name(entry)} has a broken regular expression`, `${quote(broken)} will be searched for as plain text.`, [entry.id])
    }

    if (entry.constant) continue

    const commas = keys.filter((key) => !looksLikeRegex(key) && key.includes(','))
    if (commas.length) {
      add('warning', `${name(entry)} has a keyword containing a comma`, `SillyTavern splits ${quote(commas)} into separate keywords.`, [entry.id])
    }

    const plain = keys.filter((key) => !looksLikeRegex(key))
    const short = plain.filter((key) => key.length <= 2 && !NO_SPACE_SCRIPT.test(key))
    if (short.length) {
      add('warning', `${name(entry)} has a very short keyword`, `${quote(short)} is likely to match by accident.`, [entry.id])
    }
    const common = plain.filter((key) => key.length > 2 && COMMON_WORDS.has(key.toLowerCase()))
    if (common.length) {
      add('warning', `${name(entry)} uses a very common word`, `${quote(common)} will activate it in ordinary conversation.`, [entry.id])
    }

    const lowered = plain.map((key) => key.toLowerCase())
    const repeated = [...new Set(lowered.filter((key, i) => lowered.indexOf(key) !== i))]
    if (repeated.length) {
      add('info', `${name(entry)} lists a keyword twice`, `${quote(repeated)} differs only in capital letters.`, [entry.id])
    }

    for (const key of plain) {
      const lower = key.toLowerCase()
      const owner = owners.get(lower) ?? { key, ids: new Set<string>() }
      owner.ids.add(entry.id)
      owners.set(lower, owner)
    }
  }

  for (const { key, ids } of owners.values()) {
    if (ids.size < 2) continue
    add('info', `"${key}" is shared by ${ids.size} entries`, 'They all activate together. Remove it from the ones that should not.', [...ids])
  }

  // A keyword found inside a longer one: mentioning the longer one activates both
  const all = [...owners.entries()]
  for (const [short, a] of all) {
    for (const [long, b] of all) {
      if (short === long || short.length >= long.length) continue
      if (!keyMatches(short, long, { caseSensitive: false, matchWholeWords: true })) continue
      // Within one entry the overlap changes nothing
      const others = [...a.ids].filter((id) => !b.ids.has(id))
      if (others.length === 0) continue
      add('info', `"${a.key}" is part of "${b.key}"`, `Text containing "${b.key}" also activates the entries using "${a.key}".`, [...others, ...b.ids])
    }
  }

  const rank: Record<Severity, number> = { problem: 0, warning: 1, info: 2 }
  return findings.sort((a, b) => rank[a.severity] - rank[b.severity])
}
