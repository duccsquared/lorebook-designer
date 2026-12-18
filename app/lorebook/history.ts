import { restoreSnapshot, type Snapshot } from './operations'
import type { Lorebook } from './types'

export interface HistoryItem {
  label: string
  snapshot: Snapshot
  coalesceKey?: string
  at: number
}

export interface HistoryOptions {
  limit?: number
  /** Edits with the same coalesceKey closer together than this (ms) become one undo step */
  coalesceWindowMs?: number
}

/** Older state wins: it is what undoing the whole run should go back to */
function mergeSnapshots(older: Snapshot, newer: Snapshot): Snapshot {
  const merged: Snapshot = { entries: { ...newer.entries, ...older.entries } }
  const meta = older.meta ?? newer.meta
  if (meta) merged.meta = meta
  return merged
}

export class History {
  private undoStack: HistoryItem[] = []
  private redoStack: HistoryItem[] = []
  private readonly limit: number
  private readonly coalesceWindowMs: number

  constructor(options: HistoryOptions = {}) {
    this.limit = options.limit ?? 200
    this.coalesceWindowMs = options.coalesceWindowMs ?? 1500
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  get undoLabel(): string | null {
    return this.undoStack.at(-1)?.label ?? null
  }

  get redoLabel(): string | null {
    return this.redoStack.at(-1)?.label ?? null
  }

  clear(): void {
    this.undoStack = []
    this.redoStack = []
  }

  /** Remember how to undo a change that was just made */
  record(label: string, undo: Snapshot, options: { coalesceKey?: string; at?: number } = {}): void {
    const at = options.at ?? Date.now()
    this.redoStack = []
    const last = this.undoStack.at(-1)
    if (
      options.coalesceKey !== undefined &&
      last?.coalesceKey === options.coalesceKey &&
      at - last.at < this.coalesceWindowMs
    ) {
      last.snapshot = mergeSnapshots(last.snapshot, undo)
      last.at = at
      return
    }
    const item: HistoryItem = { label, snapshot: undo, at }
    if (options.coalesceKey !== undefined) item.coalesceKey = options.coalesceKey
    this.undoStack.push(item)
    if (this.undoStack.length > this.limit) this.undoStack.shift()
  }

  undo(book: Lorebook): { book: Lorebook; label: string } | null {
    const item = this.undoStack.pop()
    if (!item) return null
    const { book: restored, redo } = restoreSnapshot(book, item.snapshot)
    this.redoStack.push({ label: item.label, snapshot: redo, at: item.at })
    return { book: restored, label: item.label }
  }

  redo(book: Lorebook): { book: Lorebook; label: string } | null {
    const item = this.redoStack.pop()
    if (!item) return null
    const { book: restored, redo: undo } = restoreSnapshot(book, item.snapshot)
    this.undoStack.push({ label: item.label, snapshot: undo, at: item.at })
    return { book: restored, label: item.label }
  }
}
