import { BUILTIN_TEMPLATE_IDS } from './templates'
import type { Entry, Lorebook } from './types'

export interface Normalized {
  book: Lorebook
  warnings: string[]
}

/**
 * Repair what a file or a bug could leave inconsistent: ids that do not match
 * their keys, duplicate uids, missing parents, parent loops, dangling links and
 * gaps in sibling order. Returns a new lorebook plus a note for each repair.
 */
export function normalizeLorebook(input: Lorebook): Normalized {
  const warnings: string[] = []
  let entries: Record<string, Entry> = {}

  for (const [key, entry] of Object.entries(input.entries)) {
    if (key !== entry.id) warnings.push(`Entry "${entry.title}" was stored under the wrong key and was fixed.`)
    if (entries[entry.id]) {
      warnings.push(`Dropped a second entry with the same id as "${entry.title}".`)
      continue
    }
    entries[entry.id] = entry
  }

  // Unique uids
  let nextUid = input.nextUid
  for (const entry of Object.values(entries)) nextUid = Math.max(nextUid, entry.uid + 1)
  const seenUids = new Set<number>()
  for (const entry of Object.values(entries).sort((a, b) => a.uid - b.uid)) {
    if (seenUids.has(entry.uid)) {
      warnings.push(`"${entry.title}" had the same uid as another entry and was given a new one.`)
      entries[entry.id] = { ...entry, uid: nextUid++ }
    }
    seenUids.add((entries[entry.id] as Entry).uid)
  }

  // Missing parents
  for (const entry of Object.values(entries)) {
    if (entry.parentId !== null && !entries[entry.parentId]) {
      warnings.push(`"${entry.title}" pointed to a missing parent and was moved to the top level.`)
      entries[entry.id] = { ...entry, parentId: null }
    }
  }

  // Parent loops
  for (const start of Object.values(entries)) {
    const seen = new Set<string>([start.id])
    let current = entries[start.id] as Entry
    while (current.parentId !== null) {
      const parent = entries[current.parentId] as Entry
      if (seen.has(parent.id)) {
        warnings.push(`"${current.title}" was part of a loop and was moved to the top level.`)
        entries[current.id] = { ...current, parentId: null }
        break
      }
      seen.add(parent.id)
      current = parent
    }
  }

  // Dangling or self links
  let removedLinks = 0
  for (const entry of Object.values(entries)) {
    const links = entry.links.filter((id) => id !== entry.id && entries[id])
    if (links.length !== entry.links.length) {
      removedLinks += entry.links.length - links.length
      entries[entry.id] = { ...entry, links }
    }
  }
  if (removedLinks) warnings.push(`Removed ${removedLinks} link(s) to entries that do not exist.`)

  // Unknown templates
  const templateIds = new Set([...BUILTIN_TEMPLATE_IDS, ...input.templates.map((template) => template.id)])
  for (const entry of Object.values(entries)) {
    if (entry.templateId !== null && !templateIds.has(entry.templateId)) {
      entries[entry.id] = { ...entry, templateId: null }
    }
  }

  // Sibling order: 0, 1, 2, ...
  const groups = new Map<string | null, Entry[]>()
  for (const entry of Object.values(entries)) {
    const group = groups.get(entry.parentId)
    if (group) group.push(entry)
    else groups.set(entry.parentId, [entry])
  }
  entries = { ...entries }
  for (const group of groups.values()) {
    group.sort((a, b) => a.sortIndex - b.sortIndex || a.uid - b.uid)
    group.forEach((entry, position) => {
      if (entry.sortIndex !== position) entries[entry.id] = { ...entry, sortIndex: position }
    })
  }

  return { book: { ...input, entries, nextUid }, warnings }
}
