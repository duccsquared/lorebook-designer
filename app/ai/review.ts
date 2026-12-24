/*
 * Proposed changes from the AI, and the rules for applying the ones the user accepts.
 * Nothing here talks to the model or changes the lorebook; it only decides what may be applied.
 */
import type { Operation } from '~/lorebook/operations'
import type { Entry, Lorebook } from '~/lorebook/types'
import { deepEqual } from '~/lorebook/util'

export interface PassageEdit {
  entryId: string
  /** Text that must still appear in the entry, word for word */
  original: string
  replacement: string
}

export interface ProposedChange {
  id: string
  kind: 'create' | 'move' | 'delete' | 'edit'
  /** One line saying what would happen */
  title: string
  /** A smaller line with more detail, such as what happens to children */
  detail: string
  /** The model's reason */
  reason: string
  /** For create, move and delete. Edits are built when applied, from the entry as it is then. */
  operations: Operation[]
  edit?: PassageEdit
  /** Changes that must be applied for this one to make sense, such as creating the new parent */
  dependsOn: string[]
  defaultAccepted: boolean
  /** Entries that must be unchanged since the proposal was made */
  expect: Entry[]
}

/** Changes that no longer fit the lorebook, because the entries involved were edited since */
export function staleChanges(book: Lorebook, changes: ProposedChange[]): Set<string> {
  const stale = new Set<string>()
  for (const change of changes) {
    const changed = change.expect.some((entry) => {
      const current = book.entries[entry.id]
      return !current || !deepEqual(current, entry)
    })
    const edit = change.edit
    const lost = edit !== undefined && !book.entries[edit.entryId]?.content.includes(edit.original)
    if (changed || lost) stale.add(change.id)
  }
  return stale
}

export interface Selection {
  /** What will really be applied */
  applied: Set<string>
  /** Ticked changes that cannot be applied, and why */
  blocked: Map<string, string>
}

/**
 * The ticked changes that can go ahead. A change is held back if it is out of date, or if a
 * change it depends on is not going ahead (for example, moves into a group that was rejected).
 */
export function effectiveSelection(changes: ProposedChange[], wanted: ReadonlySet<string>, stale: ReadonlySet<string>): Selection {
  const byId = new Map(changes.map((c) => [c.id, c]))
  const blocked = new Map<string, string>()
  const applied = new Set<string>()
  for (const change of changes) {
    if (!wanted.has(change.id)) continue
    if (stale.has(change.id)) blocked.set(change.id, 'Out of date: the entry was edited after this was suggested')
    else applied.add(change.id)
  }
  // Repeat until nothing more is held back, since holding one back can affect those that depend on it
  for (let again = true; again; ) {
    again = false
    for (const id of [...applied]) {
      const missing = byId.get(id)!.dependsOn.find((dep) => !applied.has(dep))
      if (missing === undefined) continue
      applied.delete(id)
      blocked.set(id, `Needs "${byId.get(missing)?.title ?? 'another change'}", which is not going ahead`)
      again = true
    }
  }
  return { applied, blocked }
}

export interface Built {
  operations: Operation[]
  skipped: { change: ProposedChange; reason: string }[]
}

const ORDER: Record<ProposedChange['kind'], number> = { create: 0, move: 1, edit: 2, delete: 3 }

/** The operations for the applied changes: new entries first, then moves and edits, deletions last */
export function buildOperations(book: Lorebook, changes: ProposedChange[], applied: ReadonlySet<string>): Built {
  const chosen = changes.filter((c) => applied.has(c.id)).sort((a, b) => ORDER[a.kind] - ORDER[b.kind])
  const operations: Operation[] = []
  const skipped: Built['skipped'] = []
  // Several edits can hit one entry, so each starts from the text the earlier ones left
  const text = new Map<string, string>()

  for (const change of chosen) {
    const edit = change.edit
    if (!edit) {
      operations.push(...change.operations)
      continue
    }
    const current = text.get(edit.entryId) ?? book.entries[edit.entryId]?.content
    if (current === undefined || !current.includes(edit.original)) {
      skipped.push({ change, reason: 'It overlaps another change that was applied' })
      continue
    }
    const next = current.replace(edit.original, () => edit.replacement)
    text.set(edit.entryId, next)
    operations.push({ type: 'update', id: edit.entryId, patch: { content: next } })
  }
  return { operations, skipped }
}
