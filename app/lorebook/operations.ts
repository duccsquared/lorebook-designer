import { createEntry, type EntryInit } from './factory'
import { isInSubtree } from './hierarchy'
import type { Entry, Lorebook, ScanSettings, StSettings, Template } from './types'
import { deepEqual } from './util'

/** Fields of a new entry. `id` may be chosen so later operations in the same list can refer to it. */
export type NewEntry = Omit<EntryInit, 'uid' | 'parentId' | 'sortIndex'>

export type EntryPatch = Partial<
  Pick<
    Entry,
    | 'title'
    | 'content'
    | 'summary'
    | 'summarySourceHash'
    | 'keys'
    | 'secondaryKeys'
    | 'enabled'
    | 'constant'
    | 'tags'
    | 'links'
    | 'templateId'
  >
> & { st?: Partial<StSettings> }

export interface BookPatch {
  name?: string
  description?: string
  scanSettings?: ScanSettings
  templates?: Template[]
}

export type Operation =
  | { type: 'create'; entry: NewEntry; parentId: string | null; index?: number }
  | { type: 'update'; id: string; patch: EntryPatch }
  | { type: 'move'; id: string; parentId: string | null; index?: number }
  | { type: 'delete'; id: string; children: 'promote' | 'cascade' }
  | { type: 'updateBook'; patch: BookPatch }

type BookMeta = Pick<Lorebook, 'name' | 'description' | 'scanSettings' | 'templates'>

/** The earlier state of everything an edit touched, enough to put it back */
export interface Snapshot {
  entries: Record<string, Entry | null>
  meta?: BookMeta
}

export interface ApplyResult {
  book: Lorebook
  undo: Snapshot
  /** Ids of entries created, in order */
  created: string[]
}

export class OperationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OperationError'
  }
}

export function isEmptySnapshot(snapshot: Snapshot): boolean {
  return Object.keys(snapshot.entries).length === 0 && snapshot.meta === undefined
}

const metaOf = (book: Lorebook): BookMeta => ({
  name: book.name,
  description: book.description,
  scanSettings: book.scanSettings,
  templates: book.templates,
})

class Workspace {
  entries: Record<string, Entry>
  nextUid: number
  before: Record<string, Entry | null> = {}
  metaBefore?: BookMeta
  meta: BookMeta
  created: string[] = []

  constructor(private readonly book: Lorebook) {
    this.entries = { ...book.entries }
    this.nextUid = book.nextUid
    this.meta = metaOf(book)
  }

  get(id: string): Entry {
    const entry = this.entries[id]
    if (!entry) throw new OperationError(`There is no entry with id "${id}".`)
    return entry
  }

  set(entry: Entry): void {
    const old = this.entries[entry.id]
    if (old && deepEqual(old, entry)) return
    if (!(entry.id in this.before)) this.before[entry.id] = old ?? null
    this.entries[entry.id] = entry
  }

  remove(id: string): void {
    const old = this.entries[id]
    if (!old) return
    if (!(id in this.before)) this.before[id] = old
    delete this.entries[id]
  }

  children(parentId: string | null): Entry[] {
    return Object.values(this.entries)
      .filter((entry) => entry.parentId === parentId)
      .sort((a, b) => a.sortIndex - b.sortIndex || a.uid - b.uid)
  }

  /** Put these ids, in this order, under `parentId` */
  setOrder(parentId: string | null, ids: string[]): void {
    ids.forEach((id, position) => {
      const entry = this.get(id)
      this.set({ ...entry, parentId, sortIndex: position })
    })
  }

  place(id: string, parentId: string | null, index: number | undefined): void {
    const siblings = this.children(parentId)
      .map((entry) => entry.id)
      .filter((siblingId) => siblingId !== id)
    const position = Math.min(Math.max(index ?? siblings.length, 0), siblings.length)
    siblings.splice(position, 0, id)
    this.setOrder(parentId, siblings)
  }

  requireParent(parentId: string | null): void {
    if (parentId !== null) this.get(parentId)
  }

  apply(op: Operation): void {
    switch (op.type) {
      case 'create':
        return this.create(op)
      case 'update':
        return this.update(op)
      case 'move':
        return this.move(op)
      case 'delete':
        return this.delete(op)
      case 'updateBook':
        return this.updateBook(op)
    }
  }

  private create(op: Extract<Operation, { type: 'create' }>): void {
    this.requireParent(op.parentId)
    const id = op.entry.id
    if (id !== undefined && this.entries[id]) throw new OperationError(`An entry with id "${id}" already exists.`)
    for (const linked of op.entry.links ?? []) this.get(linked)
    const entry = createEntry({ ...op.entry, uid: this.nextUid++, parentId: op.parentId, sortIndex: 0 })
    this.set(entry)
    this.created.push(entry.id)
    this.place(entry.id, op.parentId, op.index)
  }

  private update(op: Extract<Operation, { type: 'update' }>): void {
    const entry = this.get(op.id)
    const { st, ...fields } = op.patch
    if (fields.links) {
      for (const linked of fields.links) {
        if (linked === op.id) throw new OperationError('An entry cannot link to itself.')
        this.get(linked)
      }
    }
    const defined = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
    this.set({ ...entry, ...defined, st: st ? { ...entry.st, ...st } : entry.st })
  }

  private move(op: Extract<Operation, { type: 'move' }>): void {
    const entry = this.get(op.id)
    this.requireParent(op.parentId)
    if (op.parentId !== null && isInSubtree(this.snapshotBook(), op.parentId, op.id)) {
      throw new OperationError(`"${entry.title}" cannot be moved into itself or one of its own children.`)
    }
    const oldParent = entry.parentId
    this.place(op.id, op.parentId, op.index)
    if (oldParent !== op.parentId) this.setOrder(oldParent, this.children(oldParent).map((e) => e.id))
  }

  private delete(op: Extract<Operation, { type: 'delete' }>): void {
    const entry = this.get(op.id)
    const removed = new Set<string>([entry.id])

    if (op.children === 'cascade') {
      const stack = [entry.id]
      while (stack.length) {
        const parent = stack.pop() as string
        for (const child of this.children(parent)) {
          removed.add(child.id)
          stack.push(child.id)
        }
      }
    } else {
      const order = this.children(entry.parentId).flatMap((sibling) =>
        sibling.id === entry.id ? this.children(entry.id).map((child) => child.id) : [sibling.id],
      )
      this.setOrder(entry.parentId, order)
    }

    for (const id of removed) this.remove(id)
    for (const other of Object.values(this.entries)) {
      const links = other.links.filter((id) => !removed.has(id))
      if (links.length !== other.links.length) this.set({ ...other, links })
    }
    this.setOrder(entry.parentId, this.children(entry.parentId).map((e) => e.id))
  }

  private updateBook(op: Extract<Operation, { type: 'updateBook' }>): void {
    this.metaBefore ??= this.meta
    const next: BookMeta = { ...this.meta }
    for (const [key, value] of Object.entries(op.patch)) {
      if (value !== undefined) (next as Record<string, unknown>)[key] = value
    }
    this.meta = next
  }

  /** The lorebook as it is part-way through the operation list */
  private snapshotBook(): Lorebook {
    return { ...this.book, entries: this.entries }
  }

  finish(now: string): ApplyResult {
    const metaChanged = this.metaBefore !== undefined && !deepEqual(this.metaBefore, this.meta)
    const undo: Snapshot = { entries: this.before }
    if (metaChanged) undo.meta = this.metaBefore
    const changed = Object.keys(this.before).length > 0 || metaChanged
    const book: Lorebook = changed
      ? { ...this.book, ...this.meta, entries: this.entries, nextUid: this.nextUid, updatedAt: now }
      : this.book
    return { book, undo, created: this.created }
  }
}

/**
 * Apply a list of operations as one atomic change. If any operation is invalid,
 * nothing is applied and an OperationError is thrown.
 */
export function applyOperations(
  book: Lorebook,
  operations: Operation[],
  now: () => string = () => new Date().toISOString(),
): ApplyResult {
  const workspace = new Workspace(book)
  for (const operation of operations) workspace.apply(operation)
  return workspace.finish(now())
}

/** Put back what a snapshot recorded. Returns the snapshot that undoes this restore (the redo). */
export function restoreSnapshot(
  book: Lorebook,
  snapshot: Snapshot,
  now: () => string = () => new Date().toISOString(),
): { book: Lorebook; redo: Snapshot } {
  const entries = { ...book.entries }
  const redo: Snapshot = { entries: {} }
  for (const [id, entry] of Object.entries(snapshot.entries)) {
    redo.entries[id] = book.entries[id] ?? null
    if (entry) entries[id] = entry
    else delete entries[id]
  }
  let next: Lorebook = { ...book, entries, updatedAt: now() }
  if (snapshot.meta) {
    redo.meta = metaOf(book)
    next = { ...next, ...snapshot.meta }
  }
  return { book: next, redo }
}
